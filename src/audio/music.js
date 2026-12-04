/**
 * A Quiet Sudoku — optional track-backed ambient configuration.
 *
 * The audio file is NOT in the repository yet. The owner must download "Ana"
 * from mobygratis after accepting its licence and place it at the path below.
 * The game must keep working exactly the same when the file is absent.
 *
 * Do not edit, trim, loop-cut or re-encode the file. Play it whole, let
 * <audio loop> restart it, and fade only the WebAudio gain.
 *
 * The primary URL is kept in one place. If the downloaded file has another
 * supported extension, either rename it to ana.mp3 or add the matching URL to
 * MOBY_TRACK_ALTERNATES; the loader tries each URL in order.
 */

export const MOBY_TRACK_URL = './assets/audio/moby/ana.mp3';

export const MOBY_TRACK_ALTERNATES = Object.freeze([
  './assets/audio/moby/ana.ogg',
  './assets/audio/moby/ana.wav',
]);

/** Runtime Cache API bucket; deliberately separate from the service-worker precache. */
export const MOBY_CACHE_NAME = 'aqs-audio-v1';
