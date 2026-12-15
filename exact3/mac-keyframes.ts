// The Mac host accepts opacity tracks only. Keep animation bindings in the
// components so timing, stagger and reduced motion stay owned by Studio.
export function macKeyframes(source: string) {
  return source.replace(/^keyframes (nativeSlide|nativeSpin|chatSpin|framePulse|chatPulse|chatIn):((?:\n  .+)*)/gm,
    (_, name, stops: string) => {
      const header = `keyframes ${name}:`;
      if (name === 'nativeSlide' || name.endsWith('Spin')) {
        const expected = name === 'nativeSlide'
          ? '\n  from translate="-100% 0px"\n  to translate="250% 0px"'
          : '\n  from rotate="0deg"\n  to rotate="360deg"';
        if (stops !== expected) throw Error(`Unexpected Studio keyframes: ${name}`);
        return header + '\n  0% opacity=1\n  50% opacity=0.35\n  100% opacity=1';
      }
      // Preserve each authored opacity stop on mixed tracks.
      return header + stops.replace(/^  .+$/gm, line => {
        const match = /^(  (?:from|to|\d+%) opacity=[\d.]+) translate="0px -?\d+px"$/.exec(line);
        if (!match) throw Error(`Unexpected Studio keyframes: ${name}`);
        return match[1];
      });
    });
}
