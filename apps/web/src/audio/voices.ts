import type { FighterId } from 'bout'
import type { SoundId } from './mixer.ts'

export interface Voice {
  effort: SoundId
  /** Тон выдоха и тяжёлого дыхания. */
  effortPitch: number
  breathPitch: number
}

const voice = (effort: SoundId, effortPitch: number, breathPitch: number): Voice => ({ effort, effortPitch, breathPitch })

// Записанных выдохов всего два, поэтому голоса различаются тоном: чем тяжелее боец, тем ниже.
export const VOICES: Record<FighterId, Voice> = {
  ayaal: voice('effort_hero', 1, 1),
  dyuluur: voice('effort_champion', 1, 0.85),
  aisen: voice('effort_hero', 1.08, 1.08),
  keskil: voice('effort_champion', 1.06, 0.9),
  timir: voice('effort_champion', 0.94, 0.82),
  sandal: voice('effort_hero', 0.93, 0.95),
  tuyaara: voice('effort_hero', 1.32, 1.3),
  sardaana: voice('effort_hero', 1.22, 1.22),
}
