const videoExtensions = /\.(?:mp4|webm|mov)$/i;

export function isSceneVideo(filename: string): boolean {
  return videoExtensions.test(filename);
}

export type SceneVideoPlayback = { sourceStart: number; sourceDuration: number; holdLastFrame: boolean };

/** Continue one source video at natural speed across adjacent scenes that reuse it. */
export function planSceneVideoPlayback(
  filenames: string[],
  sceneStarts: number[],
  inputDurations: number[],
  videoDurations: Map<string, number>,
): (SceneVideoPlayback | null)[] {
  const playback: (SceneVideoPlayback | null)[] = filenames.map(() => null);
  for (let first = 0; first < filenames.length;) {
    const filename = filenames[first];
    if (!isSceneVideo(filename)) { first++; continue; }
    let last = first;
    while (last + 1 < filenames.length && filenames[last + 1] === filename) last++;
    const sourceDuration = videoDurations.get(filename);
    if (sourceDuration === undefined) throw new Error(`Could not read the duration of ${filename}.`);
    for (let index = first; index <= last; index++) {
      const sourceStart = sceneStarts[index] - sceneStarts[first];
      playback[index] = {
        sourceStart,
        sourceDuration: inputDurations[index],
        holdLastFrame: sourceStart >= sourceDuration - 1 / 30,
      };
    }
    first = last + 1;
  }
  return playback;
}
