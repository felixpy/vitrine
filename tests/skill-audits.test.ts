import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vitrine-audit-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function audit(tool: string, ...args: string[]) {
  const script = resolve('skills', 'vitrine-' + tool);
  const runtime = tool.endsWith('.py') ? 'python3' : process.execPath;
  const result = spawnSync(runtime, [script, ...args, '--json'], { cwd: dir, encoding: 'utf8' });
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  const report = JSON.parse(result.stdout);
  return { exit: result.status, ...report };
}

const shaderCheck = 'threejs-webgpu/scripts/check_webgpu.mjs';
const budgetCheck = 'blender/scripts/check_glb_budget.py';

describe('standalone shader audit', () => {
  it('separates CPU math, texture UVs and manually refreshed shadows from shader errors', () => {
    writeFileSync(
      join(dir, 'scene.ts'),
      `
      import * as THREE from 'three/webgpu';
      import { smoothstep, bumpMap, texture } from 'three/tsl';
      const cpu = THREE.MathUtils.smoothstep(0.5, 0, 1);
      const other = THREE.MathUtils.smoothstep(0, 0, 1);
      const note = 'smoothstep(1, 1, x)';
      // smoothstep(0, 0, x)
      const curve = smoothstep(.02, .45, x);
      const normal = bumpMap(texture(height));
      const lamp = new THREE.PointLight();
      lamp.castShadow = true;
      lamp.shadow.autoUpdate = false;
      lamp.shadow.needsUpdate = true;
      renderer.computeAsync(work);
    `,
    );
    expect(audit(shaderCheck, '.', '--strict')).toMatchObject({
      exit: 0,
      checkedFiles: 1,
      findings: [],
    });
  });

  it('finds equal literal edges in imported aliases, embedded shaders and raw WGSL', () => {
    writeFileSync(
      join(dir, 'code.ts'),
      [
        "import { smoothstep as curve, float as f } from 'three/tsl';",
        "import * as S from 'three/tsl';",
        'curve(f(.5), 5e-1, x);',
        'S.smoothstep(S.float(-2), -2.0, y);',
        'S.wgslFn(`fn f(x:f32)->f32 { return smoothstep(0f, .0, x); }`);',
        'node.gain.exponentialRampToValueAtTime(-0.0, t);',
      ].join('\n'),
    );
    writeFileSync(
      join(dir, 'raw.wgsl'),
      [
        '/* outer /* nested */ smoothstep(0,0,x) */',
        'fn g(x:f32)->f32 { return smoothstep(0.5, 0.5, x); }',
        'fn h(x:f32)->f32 { return smoothstep(1.0, 0.0, x); }',
      ].join('\n'),
    );
    const result = audit(shaderCheck, '.');
    expect(result).toMatchObject({ exit: 1, checkedFiles: 2, errors: 5, warnings: 0 });
    expect(result.findings).toMatchObject([
      { file: 'code.ts', line: 3, rule: 'wgsl-smoothstep-order' },
      { file: 'code.ts', line: 4, rule: 'wgsl-smoothstep-order' },
      { file: 'code.ts', line: 5, rule: 'wgsl-smoothstep-order' },
      { file: 'code.ts', line: 6, rule: 'webaudio-exp-ramp-zero' },
      { file: 'raw.wgsl', line: 2, rule: 'wgsl-smoothstep-order' },
    ]);
  });

  it('recognizes TSL chains and nested namespaces while leaving unrelated methods alone', () => {
    writeFileSync(
      join(dir, 'curves.ts'),
      `
      import * as THREE from 'three/webgpu';
      import { uniform } from 'three/tsl';
      uniform(.3).smoothstep(0,0);
      THREE.TSL.smoothstep(THREE.TSL.float(0), THREE.TSL.float(0), x);
      THREE.TSL.screenUV.sub(.5).length().smoothstep(0.2,0.2,);
      THREE.MathUtils.smoothstep(0,0,1);
      obj.smoothstep(0,0);
      uniform(.3).smoothstep(0,0+width);
    `,
    );
    expect(audit(shaderCheck, '.')).toMatchObject({ exit: 1, errors: 3, warnings: 0 });
  });

  it('flushes large JSON reports before returning a failing status', () => {
    writeFileSync(join(dir, 'array.wgsl'), 'let x = smoothstep(1.,1.,v);\n'.repeat(512));
    const result = audit(shaderCheck, '.');
    expect(result.exit).toBe(1);
    expect(result.findings).toHaveLength(512);
    expect(result.findings.at(-1).line).toBe(512);
  });

  it('keeps version, portability and cost advice opt-in for CI', () => {
    writeFileSync(
      join(dir, 'scene.mjs'),
      `
      import { PointLight as Bulb } from 'three/webgpu';
      import * as S from 'three/tsl';
      const lamp = new Bulb();
      lamp.castShadow = true;
      S.smoothstep(12, 3, x);
      S.bumpMap(S.positionWorld.y);
      renderer.renderAsync(scene, camera);
    `,
    );
    const result = audit(shaderCheck, '.');
    expect(result).toMatchObject({ exit: 0, errors: 0, warnings: 4 });
    expect(audit(shaderCheck, '.', '--strict')).toMatchObject({ exit: 1, errors: 0, warnings: 4 });
  });

  it('reports missing or empty inputs instead of silently passing', () => {
    expect(audit(shaderCheck, 'missing.ts')).toMatchObject({ exit: 1, checkedFiles: 0 });
    expect(audit(shaderCheck, '.')).toMatchObject({ exit: 1, checkedFiles: 0 });
  });
});

describe('delivery folder budget', () => {
  it('measures lighting, sound and unknown formats even with no mesh', () => {
    writeFileSync(join(dir, 'light.hdr'), Buffer.alloc(4 * 1024 * 1024));
    writeFileSync(join(dir, 'sky.exr'), Buffer.alloc(123));
    writeFileSync(join(dir, 'audio.mp3'), Buffer.alloc(456));
    writeFileSync(join(dir, 'poses.custom'), Buffer.alloc(789));
    const result = audit(budgetCheck, '.', '--preset', 'diorama');
    expect(result.exit).toBe(1);
    expect(result.reports[0]).toMatchObject({
      texture_bytes: 4194427,
      other_bytes: 1245,
      total_bytes: 4195672,
      ignored: [],
    });
    expect(result.reports[0].errors).toHaveLength(1);
    expect(audit(budgetCheck, '.', '--limit-mb', '5').exit).toBe(0);
  });

  it('permits a small raw triangle and distinguishes preset warnings from explicit caps', () => {
    const vertices = Buffer.alloc(36);
    vertices.writeFloatLE(1, 12);
    vertices.writeFloatLE(1, 28);
    const mesh = {
      asset: { version: '2.0' },
      buffers: [
        {
          byteLength: 36,
          uri: 'data:application/octet-stream;base64,' + vertices.toString('base64'),
        },
      ],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 3,
          type: 'VEC3',
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    };
    writeFileSync(join(dir, 'raw.gltf'), JSON.stringify(mesh));
    writeFileSync(join(dir, 'label.png'), Buffer.alloc(300 * 1024));
    const normal = audit(budgetCheck, '.', '--preset', 'diorama');
    expect(normal.exit).toBe(0);
    expect(normal.reports[0].warnings).toHaveLength(2);
    expect(audit(budgetCheck, '.', '--strict').exit).toBe(1);
    expect(audit(budgetCheck, '.', '--max-texture-kb', '256').exit).toBe(1);
  });

  it('rejects duplicate GLB JSON chunks and wrongly typed manifest fields', () => {
    const manifest = JSON.stringify({ asset: { version: '2.0' } });
    const json = Buffer.from(manifest.padEnd(Math.ceil(manifest.length / 4) * 4));
    const header = Buffer.alloc(12);
    header.write('glTF');
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 2 * (8 + json.length), 8);
    const chunk = Buffer.alloc(8);
    chunk.writeUInt32LE(json.length);
    chunk.write('JSON', 4);
    writeFileSync(join(dir, 'dup.glb'), Buffer.concat([header, chunk, json, chunk, json]));
    writeFileSync(
      join(dir, 'wrong.gltf'),
      JSON.stringify({ asset: { version: '2.0' }, extensionsUsed: 'KHR_draco_mesh_compression' }),
    );
    writeFileSync(
      join(dir, 'mesh.gltf'),
      JSON.stringify({ asset: { version: '2.0' }, meshes: {} }),
    );
    expect(audit(budgetCheck, '.').reports[0].errors).toHaveLength(3);
  });

  it('keeps malformed containers and stray authoring files blocking', () => {
    writeFileSync(join(dir, 'empty.glb'), 'glTF');
    writeFileSync(join(dir, 'source.blend1'), 'backup');
    const result = audit(budgetCheck, '.');
    expect(result.exit).toBe(1);
    expect(result.reports[0].errors).toHaveLength(2);
  });
});

const mediaTools = ['ffmpeg', 'ffprobe'].every(
  (tool) => spawnSync(tool, ['-version']).status === 0,
);

function encode(...args: string[]) {
  const result = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
}

const videoCheck = 'visual-qa/scripts/contact_sheet.py';
const x264 =
  mediaTools &&
  /\blibx264\b/.test(
    spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout,
  );

it.runIf(mediaTools)(
  'checks fractional presentation times independently of codec, including a gap',
  () => {
    for (const gap of [false, true]) {
      const file = gap ? 'gap.mkv' : 'full.mkv';
      encode(
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=96x48:rate=24000/1001:duration=1',
        ...(gap ? ['-vf', 'select=not(eq(n\\,9))'] : []),
        '-fps_mode',
        'passthrough',
        '-c:v',
        'ffv1',
        file,
      );
      const report = audit(
        videoCheck,
        file,
        '--profile',
        'frames',
        '--expect-size',
        '96x48',
        '--expect-fps',
        '24000/1001',
        '--audit-only',
      );
      expect(report).toMatchObject({ exit: gap ? 1 : 0, pass: !gap });
      expect(report.checks[0].status).toBe('PASS');
      expect(report.checks[1].status).toBe(gap ? 'FAIL' : 'PASS');
    }
  },
);

it.runIf(x264)('checks decoded size across a stream change even with a steady cadence', () => {
  for (const size of ['96x64', '128x72']) {
    encode(
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=' + size + ':rate=30:duration=1',
      '-c:v',
      'libx264',
      '-bf',
      '0',
      '-f',
      'h264',
      size + '.h264',
    );
  }
  encode('-r', '30', '-i', 'concat:96x64.h264|128x72.h264', '-c', 'copy', 'resize.mkv');
  const result = audit(
    videoCheck,
    'resize.mkv',
    '--profile',
    'frames',
    '--expect-size',
    '96x64',
    '--expect-fps',
    '30',
    '--audit-only',
  );
  expect(result).toMatchObject({
    exit: 1,
    checks: [{ status: 'FAIL', actual: expect.stringContaining('128x72') }, { status: 'PASS' }],
  });
});

it.runIf(x264)('checks the showcase container even when all stream properties match', () => {
  const input = 'testsrc2=size=192x96:rate=60:duration=1';
  encode(
    '-f',
    'lavfi',
    '-i',
    input,
    '-vf',
    'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-level:v',
    '4.2',
    '-pix_fmt',
    'yuv420p',
    '-color_range',
    'tv',
    '-colorspace',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_primaries',
    'bt709',
    '-movflags',
    '+faststart',
    'master.mp4',
  );
  encode('-i', 'master.mp4', '-c', 'copy', 'wrong.mkv');
  const flags = ['--expect-size', '192x96', '--audit-only'];
  expect(audit(videoCheck, 'master.mp4', ...flags).exit).toBe(0);
  const wrong = audit(videoCheck, 'wrong.mkv', ...flags);
  expect(wrong.exit).toBe(1);
  expect(wrong.checks).toContainEqual(
    expect.objectContaining({ check: 'container', status: 'FAIL' }),
  );
  expect(audit(videoCheck, 'wrong.mkv', ...flags, '--profile', 'frames').exit).toBe(0);
});
