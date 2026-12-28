/** Keep each transition inside both adjacent scenes, even for brief narration. */
export function transitionDurationsForScenes(sceneDurations: number[], enabled: boolean): number[] {
  return sceneDurations.map((duration, index) =>
    !enabled || index === 0 ? 0 : Math.min(0.8, sceneDurations[index - 1] * 0.4, duration * 0.4),
  );
}
