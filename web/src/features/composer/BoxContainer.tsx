// The box with the page's data: what it writes to (its line, placeholder and Send), the draft's words and files, a
// voice note recording into it, the words that may be misheard (under the box; on the phone in the box, to pick
// from), and where Send sends it.

import { useLayoutEffect, useMemo, type RefObject } from 'react'
import { useServices, useStores, useStoreValue } from '../../app/context'
import type { ProjectRoute } from '../../app/hooks'
import { boxShowsRecording, shownBox } from '../../model/boxFoot'
import { skillsOf } from '../../model/skills'
import { fileUrl } from '../../model/filesPass'
import { saidAfter } from '../../model/liveWords'
import { clock } from '../../model/time'
import { Composer } from './Composer'
import { BOX_WORDS_LOOK, Doubts, DraftWords, doubtsViewOf } from './Doubts'
import { DraftFiles } from './DraftFiles'
import { useBoxHere } from '../../app/inputs/boxHere'
import { useHeard } from './heard'

const EMPTY: Record<string, string> = {}

/** `bare`: just the box (Settings' transcription preferences), which writes what the box shown writes */
export function BoxContainer({ route, composePage, boxRef, bare = false }: { route: ProjectRoute; composePage: boolean; boxRef?: RefObject<HTMLDivElement | null>; bare?: boolean }) {
  const app = useServices('answers', 'box', 'docComments', 'docVoice', 'docs', 'fields', 'media', 'settings', 'sharedRules', 'voice', 'voiceWords')
  const stores = useStores('box', 'drafts', 'recording', 'settings')
  const shared = useStoreValue(stores.settings, (s) => s.shared)
  const skills = useMemo(() => skillsOf(shared), [shared])
  const { m, desk, mode, pick, role, key } = useBoxHere(route)
  useLayoutEffect(() => {
    if (!bare) stores.box.getState().setShown(key, role.scope)
  }, [app, stores, key, role.scope, bare])
  const recording = useStoreValue(stores.recording, (s) => s.rec)
  // the recording shows in the box wherever you are (it goes to the draft it was started in), except one whose own
  // strip is in sight (T498, T720)
  const inBox = !!recording && boxShowsRecording(recording, { place: route.place, list: desk && composePage, key })
  const rec = recording && recording.slug === route.slug && inBox ? { time: clock(recording.ms), levels: recording.levels, from: recording.from } : null
  const drafts = useStoreValue(stores.drafts, (s) => s.bySlug[route.slug]) || EMPTY
  const text = drafts[key] ?? ''
  const shown = shownBox(role, { mode, text, key, recordingFor: recording && rec ? recording.key : null })
  // its words as you speak, after the words already there (T938); none yet, the box is as ever; a voice comment's come
  // after Stop
  const said = recording && rec && !recording.about && recording.words ? saidAfter(recording.key === key ? text : '', recording.words) : ''
  const draftFiles = useStoreValue(stores.box, (s) => s.files[key])
  const showWords = useStoreValue(stores.box, (s) => s.showWords)
  const heard = useHeard(text, draftFiles)

  const send = () => {
    if (mode?.kind === 'prefs') return void app.settings.savePrefs(route.slug)
    if (mode?.kind === 'comment') return void app.docComments.saveComment(route.slug, mode.d, mode.id, key)
    if (shown.voiceComments && role.doc != null) return void app.docVoice.post(route.slug, role.doc, key) // each quote's words, a comment on its passage
    if (role.aim) return void app.docComments.comment(route.slug, role.aim.d, role.aim.target, key)
    // on a task with its question answered: it goes with what you wrote, as one answer (T145)
    void app.box.send(route.slug, m, role.scope, key, app.answers.picksOf(m, route.slug, role.scope))
  }
  const url = (f: string) => fileUrl(route.slug, f, m?.facts.filesCap)
  // words of a voice note that may be misheard: under the box; on the phone in the box itself, to pick from
  const pickWord = (fk: string, k: number, side: 'was' | 'alt') => void app.voiceWords.pick(route.slug, key, fk, k, side)
  const compose = desk && composePage
  const viewWords = !compose && heard.pickable && showWords && !rec
  const doubtsView = doubtsViewOf({ compose, pickable: heard.pickable, toCheck: heard.toCheck, showing: viewWords })
  const doubts = doubtsView ? <Doubts view={doubtsView} on={{ show: () => app.voiceWords.show(true) }} /> : null
  const phoneWords = viewWords ? (
    <DraftWords
      text={text}
      spots={heard.spots}
      className={BOX_WORDS_LOOK}
      on={{ pick: pickWord, escape: () => app.fields.focus('box'), plain: () => app.voiceWords.show(false) }}
    />
  ) : null
  return (
    <Composer
      line={shown.line}
      waiting={shown.waiting}
      lineOn={{
        stop: () => app.box.stop(),
        unpick: () => app.docs.unpick(),
        toTask: () => app.docs.toTask(),
        discard: () => app.box.discard(route.slug, key),
        sendAnswers: () => pick.d != null && app.answers.sendDoc(m, route.slug, pick.d, key),
        clearAnswers: () => pick.d != null && app.answers.clearDoc(pick.d),
      }}
      placeholder={shown.placeholder}
      sendWord={shown.send}
      text={text}
      desk={desk}
      composePage={desk && composePage}
      micTip={composePage ? 'Voice note · ⌥V' : 'Voice note · V'}
      boxRef={boxRef}
      fieldRef={app.fields.ref('box')}
      hasFiles={!!draftFiles?.length}
      attach={shown.attach}
      files={
        <DraftFiles
          files={draftFiles || []}
          url={url}
          onRemove={(fk) => app.box.removeFile(route.slug, key, fk)}
          onView={(fk) => {
            // a picture of the draft, with its others that are up
            const pics = (draftFiles || []).filter((x) => x.f && (x.mime || '').startsWith('image/')).map((x) => x.f)
            const f = draftFiles?.find((x) => x.key === fk)?.f
            if (f) app.media.view(route.slug, pics, f)
          }}
        />
      }
      doubts={doubts}
      words={phoneWords}
      rec={rec}
      said={said}
      skills={mode ? [] : skills}
      on={{
        skillsWanted: () => void app.sharedRules.load(),
        text: (v) => app.box.write(route.slug, key, v),
        send,
        attach: (list) => app.box.attach(route.slug, key, list),
        mic: (aux) => void app.voice.start(route.slug, key, role.scope, aux ? 'aux' : 'main'),
        recCancel: () => void app.voice.cancel(),
        recStop: () => void app.voice.finish(false),
        recSend: () => void app.voice.finish(true),
      }}
    />
  )
}
