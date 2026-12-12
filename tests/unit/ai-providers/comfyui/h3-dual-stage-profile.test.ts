import { describe, expect, it } from 'vitest'
import {
  H3_DUAL_STAGE_RUNTIME_PROFILE,
  buildH3PromptGraph,
} from '@/lib/ai-providers/comfyui/profiles'

const prompt = 'subject_definitions:\n<Subject 1> is represented by <Picture 1>.'

describe('MiniMax H3 Ref T8 dual-stage profile', () => {
  // T8 learned_upscale_geometry (preserve_source) uses decimal megapixels and
  // minimizes aspect error before size error on the 32-pixel grid.
  it.each([
    { aspectRatio: '16:9' as const, duration: 4, width: 1312, height: 736, frames: 107 },
    { aspectRatio: '9:16' as const, duration: 5, width: 736, height: 1312, frames: 124 },
    { aspectRatio: '21:9' as const, duration: 10, width: 1536, height: 672, frames: 243 },
    { aspectRatio: '9:16' as const, duration: 15, width: 608, height: 1088, frames: 362 },
    { aspectRatio: '9:21' as const, duration: 15, width: 512, height: 1248, frames: 362 },
  ])('preserves T8 geometry and the joint timeline at $duration seconds, $aspectRatio', ({
    aspectRatio, duration, width, height, frames,
  }) => {
    const { graph, profile } = buildH3PromptGraph({
      mode: 'reference',
      prompt,
      referenceImageFilenames: ['waoowaoo/prompt/reference-image-00.png'],
      referenceAudioFilenames: [],
      requestedDurationSeconds: duration,
      aspectRatio,
      seed: 7,
    })
    const [low, high] = profile.conditioningNodeIds
    expect(graph[low]?.inputs.length).toBe(frames)
    expect(graph[high]?.inputs).toMatchObject({ width, height, length: frames })
  })

  it('binds ordered image and audio loaders to both conditioning passes without mutating the template', () => {
    const imageFilenames = Array.from(
      { length: 9 },
      (_, index) => `waoowaoo/prompt/reference-image-${String(index).padStart(2, '0')}.png`,
    )
    const audioFilenames = [
      'waoowaoo/prompt/reference-audio-00.mp3',
      'waoowaoo/prompt/reference-audio-01.wav',
    ]
    const built = buildH3PromptGraph({
      mode: 'reference',
      prompt,
      referenceImageFilenames: imageFilenames,
      referenceAudioFilenames: audioFilenames,
      requestedDurationSeconds: 15,
      aspectRatio: '16:9',
      seed: 8,
    })
    for (const [index, filename] of imageFilenames.entries()) {
      const nodeId = built.profile.referenceImageNodeIds[index]!
      expect(built.graph[nodeId]).toEqual({ class_type: 'LoadImage', inputs: { image: filename } })
      for (const conditioningId of built.profile.conditioningNodeIds) {
        expect(built.graph[conditioningId]?.inputs[`ref_images.ref_image_${String(index)}`]).toEqual([nodeId, 0])
      }
    }
    for (const [index, filename] of audioFilenames.entries()) {
      const nodeId = built.profile.referenceAudioNodeIds[index]!
      expect(built.graph[nodeId]).toEqual({ class_type: 'LoadAudio', inputs: { audio: filename } })
      for (const conditioningId of built.profile.conditioningNodeIds) {
        expect(built.graph[conditioningId]?.inputs[`ref_audios.ref_audio_${String(index)}`]).toEqual([nodeId, 0])
      }
    }
    expect(built.graph[built.profile.promptNodeId]?.inputs.prompt).toBe(prompt)
    expect(H3_DUAL_STAGE_RUNTIME_PROFILE.workflow['6']?.inputs.image).toBe('reference-image-00.png')
    expect(H3_DUAL_STAGE_RUNTIME_PROFILE.workflow['18']?.inputs.audio).toBe('reference-audio-00.mp3')
  })

  it('rejects reference counts and durations outside the declared Ref boundary', () => {
    const common = {
      mode: 'reference' as const,
      prompt,
      referenceAudioFilenames: [],
      aspectRatio: '16:9' as const,
      seed: 9,
    }
    expect(() => buildH3PromptGraph({
      ...common,
      referenceImageFilenames: [],
      requestedDurationSeconds: 5,
    })).toThrow('COMFYUI_H3_REFERENCE_IMAGES_COUNT_INVALID:9')
    expect(() => buildH3PromptGraph({
      ...common,
      referenceImageFilenames: Array.from({ length: 10 }, (_, index) => `${String(index)}.png`),
      requestedDurationSeconds: 5,
    })).toThrow('COMFYUI_H3_REFERENCE_IMAGES_COUNT_INVALID:9')
    expect(() => buildH3PromptGraph({
      ...common,
      referenceImageFilenames: ['one.png'],
      requestedDurationSeconds: 3,
    })).toThrow('H3_REQUESTED_DURATION_INVALID:reference:3')
  })
})
