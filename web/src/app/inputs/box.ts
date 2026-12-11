// The box: what it writes to, its draft there (words and files), and sending. A draft belongs to what it is written
// to: a task (a reply, "F12"), a new input ("new"), an edit of something you said ("edit r12", "append r12"), so
// unsent words never go elsewhere. A file is sent to Taska as soon as you add it; what you send waits for its files.
// What is still on its way can be cancelled (its ×); once Taska has it, its ⋯ deletes it (T666: no Undo for a while
// after sending). An edit or details added show at once and are saved behind you.

import { Delivery } from '../../api/delivery'
import { Abandoned } from '../../api/http'
import type { TaskaApi } from '../../api/taska'
import type { ProjectModel } from '../../model/project'
import type { Answered } from '../../model/types'
import { askTarget, docTarget, fillingOf, formSig, questionsOf } from '../../model/forms'
import { inputCode } from '../../model/words'
import { draftNotes, ownWords, shownNotes, splitVoices, wordsByFile } from '../../model/voices'
import { outgoingText } from '../../model/outgoing'
import { goingUp, isUp } from '../../model/fileStates'
import { docDraft, draftKey, keyOf, NEW_DRAFT, PREFS_DRAFT, replyDraft, scopeDraft, type DraftKey } from '../../model/draftTarget'
import type { BoxStore, DraftFile } from '../../stores/box'
import type { BoxMode } from '../../model/boxFoot'
import type { SentFile } from '../../model/commands'
import type { DraftsStore } from '../../stores/drafts'
import type { OutboxStore } from '../../stores/outbox'
import type { FormFillStore } from '../../stores/formFill'
import type { KeyValueStore } from '../../stores/storage'
import type { ChangeRunner } from '../changeRunner'
import type { InputSender } from './inputSender'
import type { Toasts } from '../page/toasts'

export interface BoxDeps {
  api: TaskaApi
  store: BoxStore
  drafts: DraftsStore
  outbox: OutboxStore
  inputs: InputSender
  runner: ChangeRunner
  toasts: Toasts
  /** kept in this browser until it is up and sent: its id there */
  keep?(blob: Blob): string
  /** a voice note is being recorded */
  recording?(): boolean
  /** to the box a draft belongs to */
  goDraft?(key: DraftKey): void
  /** the project's model now (Undo puts back what it says then) */
  model?(slug: string): ProjectModel | null
  /** the forms being filled in: an answer taken back to change is filled in again there */
  forms?: FormFillStore
  /** this browser's own store: the words an input had when you began an edit of it */
  kv?: KeyValueStore
  /** the project loaded afresh */
  refresh?(slug: string): Promise<void>
  /** the other tabs: this draft went out from here */
  sent?(slug: string, key: DraftKey): void
  /** a reply to the task open: its talk goes to its end, where the reply shows */
  replied?(slug: string, scope: string): void
  /** what has to reach Taska is asked until it answers (its pauses end at once when Taska may be back) */
  delivery?: Delivery
}

export class Box {
  private readonly d: BoxDeps
  private n = 0
  private readonly waitingUp = new Set<string>() // edits that save once their files are up
  constructor(d: BoxDeps) {
    this.d = d
    // a new input not sent stays in its draft when the box goes to write elsewhere: it says so
    d.store.subscribe((s, was) => {
      if (s.slug !== was.slug || was.shown.key !== NEW_DRAFT || s.shown.key === NEW_DRAFT || this.d.recording?.()) return
      if (!this.text(s.slug, NEW_DRAFT).trim() && !s.files[NEW_DRAFT]?.length) return
      setTimeout(() => this.d.toasts.show('New input kept as draft', () => this.d.goDraft?.(NEW_DRAFT), { label: 'Open' }))
    })
  }

  /** The draft the box shows: what it writes to (`doc`: a comment on that document). */
  key(scope: string | null, mode: BoxMode = this.d.store.getState().mode, doc: number | null = null): DraftKey {
    if (mode?.kind === 'correct') return draftKey({ kind: 'correct', id: mode.id })
    if (mode?.kind === 'amend') return draftKey({ kind: 'amend', mode: mode.mode, id: mode.id })
    if (mode?.kind === 'comment') return draftKey({ kind: 'comment', d: mode.d, id: mode.id })
    if (mode?.kind === 'prefs') return PREFS_DRAFT
    if (doc != null) return docDraft(doc)
    return scopeDraft(scope)
  }

  /** What the draft holds, taken out of the box (its files once they are up). */
  take(slug: string, key: DraftKey): { text: string; files: DraftFile[] } {
    const text = this.text(slug, key).trim()
    const files = [...(this.d.store.getState().files[key] || [])]
    this.write(slug, key, '')
    this.d.store.getState().takeFiles(key)
    return { text, files }
  }

  /** Let go of what the draft holds (its words and files); Undo brings them back. */
  discard(slug: string, key: DraftKey): void {
    const { text, files } = this.take(slug, key)
    this.d.toasts.show('Discarded', () => this.putBack(slug, key, text, files))
  }

  /** It was not saved: the words come back to the draft, before what was written since. */
  putBack(slug: string, key: DraftKey, text: string, files: DraftFile[] = []): void {
    const now = this.text(slug, key).trim()
    this.write(slug, key, [text, now].filter(Boolean).join('\n'))
    if (files.length) this.d.store.getState().putFiles(key, files)
  }

  /** Edit a comment of yours: the box writes there, beginning with its words. */
  commentStart(slug: string, d: number, id: number, was: string): void {
    this.d.store.getState().setMode({ kind: 'comment', d, id, was })
    const key = draftKey({ kind: 'comment', d, id })
    if (!this.text(slug, key).trim()) this.write(slug, key, was)
  }

  text(slug: string, key: DraftKey): string {
    return this.d.drafts.getState().of(slug)[key] || ''
  }

  write(slug: string, key: DraftKey, text: string): void {
    this.d.drafts.getState().set(slug, key, text)
  }

  /** Files added to the draft: each goes up at once. */
  attach(slug: string, key: DraftKey, list: File[]): void {
    for (const file of list) {
      const fk = `local-${Date.now().toString(36)}-${++this.n}`
      const image = (file.type || '').startsWith('image/')
      const rid = this.d.keep?.(file)
      const f: DraftFile = { key: fk, f: '', name: file.name || 'file', mime: file.type || 'application/octet-stream', size: file.size, uploading: true, t: Date.now(), plain: true, ...(rid ? { rid } : {}), ...(image && typeof URL !== 'undefined' ? { preview: URL.createObjectURL(file) } : {}) }
      this.d.store.getState().addFile(key, f)
      void this.upload(slug, fk, file)
    }
  }

  /** A kept file not up before the reload: up now. */
  resume(slug: string, fk: string, blob: Blob, name: string): void {
    void this.upload(slug, fk, blob, name)
  }

  /** Up to Taska, tried again with growing pauses for as long as it cannot be reached (api/delivery); refused (too
   * big), it leaves the draft (what was sent goes without it) and says so. */
  private async upload(slug: string, fk: string, file: Blob, name = (file as File).name || 'file'): Promise<void> {
    const st = () => this.d.store.getState()
    const draft = () => Object.keys(st().files).find((k) => st().files[k].some((f) => f.key === fk))
    const wanted = () => !!draft() || this.d.outbox.getState().list.some((o) => o.files.some((f) => f.key === fk))
    try {
      const up = await (this.d.delivery ?? new Delivery()).until(() => this.d.api.upload(slug, file, name), { again: wanted })
      const patch = { f: up.f, name: up.name, mime: up.mime, size: up.size, uploading: false, failed: false }
      st().updateFile(fk, patch)
      this.d.outbox.getState().updateFile(fk, patch)
      void this.d.inputs.flush()
    } catch (ex) {
      if (ex instanceof Abandoned || !wanted()) return // taken off the draft meanwhile
      const key = draft()
      if (key) st().removeFile(keyOf(key), fk)
      this.d.outbox.getState().updateFile(fk, { uploading: false, failed: true })
      void this.d.inputs.flush()
      this.d.toasts.show(`Failed to upload ${name}`)
    }
  }

  /** A file off the draft; a voice note takes the words it put there with it, and both come back with Undo. */
  removeFile(slug: string, key: DraftKey, fk: string): void {
    const st = this.d.store.getState()
    const files = st.files[key] || []
    const i = files.findIndex((f) => f.key === fk)
    const f = files[i]
    if (!f) return
    const before = this.text(slug, key)
    st.removeFile(key, fk)
    if (!f.trAdded || !before.includes(f.trAdded)) return
    this.write(slug, key, before.replace(f.trAdded, '').replace(/\n{3,}/g, '\n\n').trim())
    this.d.toasts.show('Voice note removed', () => {
      const rest = this.d.store.getState().takeFiles(key)
      this.d.store.getState().putFiles(key, [...rest.slice(0, i), f, ...rest.slice(i)])
      this.write(slug, key, before)
    })
  }

  /** The draft `key` went out from this tab: the other tabs drop it from their box. */
  markSent(slug: string, key: DraftKey): void {
    this.d.sent?.(slug, key)
  }

  /** Send what the box has, to what it writes to. `answer`: what is answered on the task's questions, which goes with
   * it as one answer (T145: the answers and what you wrote go together, whichever you send with). -> whether anything
   * went */
  send(slug: string, m: ProjectModel | null, scope: string | null, draft?: DraftKey, answer?: { answers: Answered[]; partial?: boolean; done(): void } | null): boolean {
    const st = this.d.store.getState()
    const mode = st.mode
    const key = draft ?? this.key(scope, mode)
    const text = this.text(slug, key).trim()
    const files = st.files[key] || []
    // the task's own reply, with the choices picked on its question (not an edit or a correction the box writes)
    if (answer && scope && key === replyDraft(scope)) {
      this.write(slug, key, '')
      st.takeFiles(key)
      const said = splitVoices(text, draftNotes(files))
      // Taska says what it answers before your words, and moves the notes' places after it (T910)
      this.d.inputs.push({ slug, text: said.text, words: ownWords(said.words, files), scope, files: placedFiles(files, said.at, 0), quiet: true, kind: 'answer', answers: answer.answers, ...(answer.partial ? { partial: true } : {}) })
      answer.done()
      if (text || files.length) this.markSent(slug, key)
      return true
    }
    if (mode?.kind === 'correct') return this.correct(slug, m, mode, key)
    if (!text && !files.length) return false
    if (mode?.kind === 'amend') {
      // a voice note or picture still going up: the save waits for it (T637), then goes by itself
      if (files.some(goingUp)) return this.amendWhenUp(slug, mode, key)
      return this.amend(slug, m, mode, key, text)
    }
    this.write(slug, key, '')
    st.takeFiles(key)
    // what was typed goes as the input's words; each voice note's words, as you left them, go to the note (T682)
    const said = splitVoices(text, draftNotes(files))
    this.d.inputs.push({ slug, text: said.text, words: ownWords(said.words, files), scope, files: placedFiles(files, said.at) })
    this.markSent(slug, key)
    if (scope) this.d.replied?.(slug, scope)
    return true
  }

  /** More to add to input `id` that is not in the box (a voice note said on its own line, T657): added as Add more
   * adds, the box left as it is; the line says it is on its way meanwhile. -> anything went */
  appendFrom(slug: string, m: ProjectModel | null, id: string): boolean {
    const r = m?.byId.get(id)
    if (!r || r.moved) return false
    const mode = { kind: 'amend', id, mode: 'append', v: r.v || 0, base: r.text } as const
    const key = draftKey(mode)
    const text = this.text(slug, key).trim()
    const files = this.d.store.getState().files[key] || []
    if (!text && !files.length) return false
    if (files.some(goingUp)) return this.amendWhenUp(slug, mode, key, true)
    return this.amend(slug, m, mode, key, text)
  }

  /** Save the edit once the box's files for it are up (the store says so when each upload ends). -> it will go */
  private amendWhenUp(slug: string, mode: Extract<BoxMode, { kind: 'amend' }>, key: DraftKey, quiet = false): boolean {
    if (this.waitingUp.has(key)) return true
    this.waitingUp.add(key)
    if (!quiet) this.d.toasts.show(`Saving ${inputCode(mode.id)} once the upload ends`)
    const stop = this.d.store.subscribe((s) => {
      const files = s.files[key] || []
      if (files.some(goingUp) || !this.waitingUp.has(key)) return
      this.waitingUp.delete(key)
      stop()
      const text = this.text(slug, key).trim()
      if (text || files.some(isUp)) this.amend(slug, this.d.model?.(slug) ?? null, mode, key, text)
    })
    return true
  }

  /** An edit of something you said, or details added: it shows at once and is saved behind you. */
  private amend(slug: string, m: ProjectModel | null, mode: Extract<BoxMode, { kind: 'amend' }>, key: DraftKey, text: string): boolean {
    const st = this.d.store.getState()
    const drafts = st.takeFiles(key)
    this.write(slug, key, '')
    // the box was writing this (it may write something else by now: it goes on with that)
    if (st.mode?.kind === 'amend' && st.mode.id === mode.id && st.mode.mode === mode.mode) st.setMode(null)
    const r = m?.byId.get(mode.id)
    this.d.toasts.show(mode.mode === 'edit' ? `${inputCode(mode.id)} updated` : `Added to ${inputCode(mode.id)}`)
    const up = drafts.filter(isUp)
    // an edit begins with what was said (typed, its voice notes' words where they were put): what was typed goes as
    // its words, the notes' words as you left them go to the notes (T682), and where each is in the words (T838)
    const said = splitVoices(text, [...(mode.mode === 'edit' ? shownNotes(r?.files) : []), ...draftNotes(up)], mode.mode === 'edit' ? (r?.typed ?? r?.text) : undefined)
    const files = up.map((f) => ({ f: f.f, name: f.name, mime: f.mime, size: f.size, ...(said.at[f.key] != null ? { at: said.at[f.key] } : {}) }))
    const words = { ...wordsByFile(said.words, up), ...Object.fromEntries(Object.entries(said.words).filter(([k]) => !up.some((f) => f.key === k))) }
    const places = mode.mode === 'edit' ? Object.fromEntries(Object.entries(said.at).filter(([k]) => !up.some((f) => f.key === k))) : {}
    text = said.text
    const what = mode.mode === 'edit' ? `editing ${inputCode(mode.id)}` : `adding to ${inputCode(mode.id)}`
    void (async () => {
      const ok = await this.d.runner.change(slug, { op: 'amend', id: mode.id, mode: mode.mode, v: mode.v, text, files, ...(Object.keys(words).length ? { words } : {}), ...(Object.keys(places).length ? { places } : {}) }, what, { mode: 'own' })
      if (!ok) await this.editedElsewhere(slug, mode, key, text, files, drafts, what, words)
    })()
    return true
  }

  /** Your edit or addition was refused: the page works it out itself instead of showing an error (T637, Yadong:
   * show no error that can be avoided, mend what can be mended). Added words never clash: they go on after what it
   * says now. An edit made while it changed elsewhere is saved over the newest version; the other version stays in
   * the input's history (only words added after yours are merged in). Refused with nothing changed: tried once
   * more; only if that fails too do your words come back in the box, with the reason. */
  private async editedElsewhere(slug: string, mode: Extract<BoxMode, { kind: 'amend' }>, key: DraftKey, text: string, files: SentFile[], drafts: DraftFile[], said: string, words: Record<string, string>): Promise<void> {
    await this.d.refresh?.(slug)
    const r = this.d.model?.(slug)?.byId.get(mode.id)
    if (!r) return
    const code = inputCode(mode.id)
    const v = r.v || 0
    const again = (t: string) => this.d.runner.change(slug, { op: 'amend', id: mode.id, mode: mode.mode, v, text: t, files, ...(Object.keys(words).length ? { words } : {}) }, said)
    if (v !== mode.v) {
      if (mode.mode === 'append') {
        if (await again(text)) return
      } else {
        const merged = mode.base != null && r.text !== mode.base && r.text.startsWith(mode.base) ? text + r.text.slice(mode.base.length) : text
        if (await again(merged)) {
          if (merged === text && mode.base != null && r.text !== mode.base) this.d.toasts.show(`${code} updated; the version from another window is in its history`)
          return
        }
      }
    } else if (await again(text)) return
    // refused twice: the words come back to the box, and what it says now is on the box's line
    this.d.store.getState().setMode({ ...mode, v, base: r.text })
    this.write(slug, key, text)
    if (drafts.length) this.d.store.getState().putFiles(key, drafts)
    this.d.toasts.show(`${code}: your change did not go through. Your words are back in the box; send again`, null, { error: true, sticky: true })
  }

  /** What did not go out yet (`q`), back in the box to change (the box must be empty); one going out right now is
   * deleted as soon as Taska has it, as a cancelled one is. `away`: how sure the page that offered Edit was that Taska
   * is out of reach. -> it came back */
  editOutgoing(slug: string, key: DraftKey, q: string, away: number): boolean {
    const o = this.d.outbox.getState().list.find((x) => x.q === q && x.slug === slug)
    if (!o) return false
    if (this.text(slug, key).trim() || (this.d.store.getState().files[key] || []).length) {
      this.d.toasts.show('Send or clear the box first')
      return false
    }
    if (!this.d.inputs.step(q, 'edit', away)) return false
    this.write(slug, key, outgoingText(o)) // what was typed with each voice note's words, as you left them
    if (o.answers?.length) this.picksBack(slug, o.answers)
    if (o.files.length) this.d.store.getState().putFiles(key, o.files.map((f) => ({ ...f, key: f.key || f.f })))
    return true
  }

  /** An answer taken back to change (T912): what it picked is back in its forms, to pick again and send. */
  private picksBack(slug: string, answers: readonly Answered[]): void {
    const m = this.d.model?.(slug)
    const forms = this.d.forms
    if (!m || !forms) return
    for (const a of answers) {
      const form = a.msg != null ? m.tasks.flatMap((t) => t.thread).find((x) => x.id === a.msg)?.form : m.docs.find((d) => d.d === a.d)?.form
      const qs = questionsOf(form)
      if (qs.length) forms.getState().set(a.msg != null ? askTarget(a.msg) : docTarget(a.d ?? 0), { sig: formSig(qs), filling: fillingOf(qs, a.values) })
    }
  }

  /** What you sent and Taska does not have yet, cancelled (its ×, T666): it does not go; one going out right now is
   * deleted as soon as Taska has it. Once Taska has an input, its ⋯ deletes it. */
  cancel(q: string): void {
    this.d.inputs.step(q, 'cancel')
  }

  /** Edit or add details to something you said: the box writes there (an edit begins with its words). */
  amendStart(slug: string, m: ProjectModel | null, id: string, mode: 'edit' | 'append'): void {
    const r = m?.byId.get(id)
    if (!r || r.moved) return
    this.d.store.getState().setMode({ kind: 'amend', id, mode, v: r.v || 0, base: r.text })
    const key = draftKey({ kind: 'amend', mode, id })
    const base = this.editBase(slug, key)
    if (mode === 'edit' && !this.text(slug, key).trim()) this.write(slug, key, r.text)
    else if (mode === 'edit' && base != null && base !== r.text) {
      // your edit not saved began before it changed elsewhere: what was added since goes on after your words
      if (r.text.startsWith(base)) {
        this.write(slug, key, this.text(slug, key) + r.text.slice(base.length))
        this.d.toasts.show(`${inputCode(id)}: merged new text from another window`)
      } else this.d.toasts.show(`${inputCode(id)} changed in another window since you began: sending keeps yours, the other version stays in its history`) // the box's line shows what it says now
    }
    this.editBase(slug, key, r.text)
  }

  /** The words an input had when you began an edit of it (kept with the draft, in this browser). */
  private editBase(slug: string, key: DraftKey, set?: string): string | null {
    const kv = this.d.kv
    if (!kv) return null
    const all = kv.getJson<Record<string, string>>('taska.editbase.' + slug) || {}
    if (set === undefined) return all[key] ?? null
    kv.setJson('taska.editbase.' + slug, { ...all, [key]: set })
    return null
  }

  /** Words selected in a voice note's input: corrected in the box (the input changes, Taska remembers the spelling). */
  correctStart(id: string, wrong: string, v: number, bySel = true): void {
    this.d.store.getState().setMode({ kind: 'correct', id, wrong, v, bySel })
  }

  /** The right words: the input shows them at once and they are saved behind you, with Undo (words and spelling). */
  private correct(slug: string, m: ProjectModel | null, mode: Extract<BoxMode, { kind: 'correct' }>, key: DraftKey): boolean {
    const right = this.text(slug, key).replace(/\s+/g, ' ').trim()
    if (!right) return false
    const r = m?.byId.get(mode.id)
    const before = r?.text
    // to put it back: what was typed, and each voice note's words, as they were (T682)
    const was = r ? { text: r.typed ?? r.text, words: Object.fromEntries(shownNotes(r.files).map((n) => [n.f, n.words])) } : null
    this.write(slug, key, '')
    this.d.store.getState().setMode(null)
    if (typeof getSelection !== 'undefined') getSelection()?.removeAllRanges()
    // the spelling there was before (for Undo) is asked for meanwhile: the correction goes out at once (T645)
    const hadAsked = this.d.api.corrections().then((l) => l.find((x) => x.wrong === mode.wrong), () => undefined)
    void (async () => {
      const ok = await this.d.runner.change(slug, { op: 'correct', id: mode.id, wrong: mode.wrong, right, v: mode.v }, `correcting ${inputCode(mode.id)}`)
      if (!ok) {
        this.d.store.getState().setMode(mode)
        this.putBack(slug, key, right)
        return
      }
      this.d.toasts.show(`Fixed ${inputCode(mode.id)} · \u201c${right}\u201d remembered`, async () => {
        const had = await hadAsked
        // the words come back, and the spelling is forgotten (or the one before comes back)
        const now = this.d.model?.(slug)?.byId.get(mode.id)
        if (now && was && before != null && now.text !== before) await this.d.runner.change(slug, { op: 'amend', id: mode.id, mode: 'edit', v: now.v || 0, text: was.text, words: was.words }, `putting back ${inputCode(mode.id)}`)
        await this.d.api.setCorrection(had?.wrong ? { wrong: mode.wrong, right: had.right, undo: true } : { wrong: mode.wrong }).catch(() => {})
        this.d.toasts.show(`Put back \u201c${mode.wrong}\u201d in ${inputCode(mode.id)}${had ? '' : ', and forgot the spelling'}`)
      })
    })()
    return true
  }

  stop(): void {
    if (this.d.store.getState().mode?.kind === 'correct' && typeof getSelection !== 'undefined') getSelection()?.removeAllRanges()
    this.d.store.getState().setMode(null)
  }
}

/** A draft's files as they go, each voice note with its place in the words sent (T838; `base`: words put before). */
function placedFiles<T extends { key: string }>(files: readonly T[], at: Readonly<Record<string, number>>, base = 0): (T & { at?: number })[] {
  return files.map((f) => (at[f.key] != null ? { ...f, at: base + (at[f.key] ?? 0) } : { ...f }))
}
