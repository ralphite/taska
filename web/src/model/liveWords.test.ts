import { describe, expect, test } from 'vitest'
import { LIVE_RATE, NOTHING_HEARD, downsampler, hearLive, liveText, saidAfter } from './liveWords'

// T938: the live model's words as they come (real messages of gemini-transcribe-live-1, 12-11), read as they read.
describe('the words as you speak', () => {
  test('its words so far, then its last word on them', () => {
    let h = hearLive(NOTHING_HEARD, { serverContent: { interimInputTranscription: { text: '导出' } } })
    h = hearLive(h, { serverContent: { interimInputTranscription: { text: '导出的时候要保留我选的筛选和排 序, 还有' } } })
    expect(liveText(h)).toBe('导出的时候要保留我选的筛选和排序，还有')
    h = hearLive(h, { serverContent: { inputTranscription: { text: '导出的时候要保留我选的筛选和排序。还有，手机上点 export 按钮没有反应。' } } })
    expect(liveText(h)).toBe('导出的时候要保留我选的筛选和排序。还有，手机上点 export 按钮没有反应。')
    expect(hearLive(h, { serverContent: { generationComplete: true } })).toBe(h)
  })

  test('Chinese marks, no stray spaces between Chinese words, English kept apart, the spellings put right', () => {
    const h = { done: '', now: '还有手机上 点 export 按钮没有 反应, 先修这个, 改完 以后在手机上试一 下再告诉我。用 斯多利 看' }
    expect(liveText(h, [['斯多利', 'Storybook']])).toBe('还有手机上点 export 按钮没有反应，先修这个，改完以后在手机上试一下再告诉我。用Storybook看')
  })

  test('said after typed words, on a line of their own', () => {
    expect(saidAfter('排序也要保留。', '导出')).toBe('排序也要保留。\n导出')
    expect(saidAfter('', '导出')).toBe('导出')
    expect(saidAfter('排序', '')).toBe('排序')
  })
})

describe('the sound the model wants: 16 kHz, 16-bit', () => {
  test('48 kHz in stretches of any length: a third of the samples, each the mean of three', () => {
    const down = downsampler(48000)
    const sound = Float32Array.from({ length: 4800 }, (_, i) => (i % 3 === 0 ? 0.3 : 0.6))
    const out = [...down(sound.subarray(0, 1000)), ...down(sound.subarray(1000))]
    expect(out.length).toBe(1600)
    expect(out.every((v) => v === Math.round(0.5 * 32767))).toBe(true)
  })

  test('44.1 kHz: as many as a tenth of a second holds, within one', () => {
    const down = downsampler(44100)
    let n = 0
    for (let i = 0; i < 10; i++) n += down(new Float32Array(441)).length
    expect(Math.abs(n - LIVE_RATE / 10)).toBeLessThanOrEqual(1)
  })
})
