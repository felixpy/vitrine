import { parts, levelsFor } from './parts';
import { litPart, type readShade } from './shade';
import type { GeometryPacket } from './workshop';

self.addEventListener('message', ({ data }: MessageEvent<ReturnType<typeof readShade>>) => {
  for (const [i, name] of parts.entries()) {
    const levels = levelsFor(name);
    for (const level of levels) {
      const g = litPart(name, level, data);
      const packet: GeometryPacket = {
        name,
        level,
        progress: (i + 1) / parts.length,
        position: g.getAttribute('position').array,
        inlay: g.getAttribute('inlay').array,
        normal: g.getAttribute('normal').array,
        uv: g.getAttribute('uv').array,
        index: g.index!.array,
      };
      self.postMessage(packet, {
        transfer: [
          packet.position.buffer,
          packet.inlay.buffer,
          packet.normal.buffer,
          packet.uv.buffer,
          packet.index.buffer,
        ],
      });
    }
  }
  self.postMessage(null, { transfer: [] });
});
