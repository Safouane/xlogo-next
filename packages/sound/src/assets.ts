// SPDX-License-Identifier: Apache-2.0
import processor from 'spessasynth_lib/dist/spessasynth_processor.min.js?url';
import soundFont from '../assets/MuseScore_General.sf3?url';
import type { PlayerUrls } from './player';

/**
 * Where the built application finds the synthesiser's worklet and the
 * bundled SoundFont: MuseScore General by S. Christian Collins, MIT licence
 * (decision S1; see `assets/MuseScore_General_License.md` and NOTICE).
 */
export const PLAYER_URLS: PlayerUrls = { processor, soundFont };
