// Image and audio tool pages (F-015): picks the page for a tool and gives it a session,
// so camera, microphone and sound stop when the user leaves the page or the app is hidden.

import { newSession } from './mediabase.js';
import { exifPage, layersPage, qrPage } from './imagetools.js';
import { spectrogramPage, dtmfPage, morseAudioPage } from './audiotools.js';

const PAGES = { exif: exifPage, imagelayers: layersPage, qrscan: qrPage, spectrogram: spectrogramPage, dtmf: dtmfPage, morseaudio: morseAudioPage };

/** Draw a media tool into the tool form and output. ctx: { toast, renderOutput }. */
export function renderMedia(tool, form, output, ctx) {
  const session = newSession();
  // Results can be sent on to other tools (F-011); the way back is the empty tool page.
  const chain = { tool, values: {}, from: '' };
  PAGES[tool.media](form, output, { ...ctx, session, chain });
}
