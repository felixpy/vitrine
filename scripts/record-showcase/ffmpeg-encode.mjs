import { spawn } from 'node:child_process';

const BT709_FILTER_TAIL =
  'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,' +
  'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';

export function buildFfmpegArgs({ fps, fast, watermarkPath, outMp4 }) {
  const inputCodec = fast ? 'mjpeg' : 'png';
  const ffmpegArgs = [
    '-y',
    '-f',
    'image2pipe',
    '-vcodec',
    inputCodec,
    '-framerate',
    String(fps),
    '-i',
    '-',
  ];

  if (watermarkPath) {
    ffmpegArgs.push(
      '-i',
      watermarkPath,
      '-filter_complex',
      `[0:v]format=rgba[base];[base][1:v]overlay=0:0:format=auto,${BT709_FILTER_TAIL}[out]`,
      '-map',
      '[out]',
    );
  } else {
    ffmpegArgs.push('-vf', BT709_FILTER_TAIL);
  }

  ffmpegArgs.push(
    '-an',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-level:v',
    '4.2',
    '-preset',
    'slow',
    '-crf',
    '16',
    '-maxrate',
    '16M',
    '-bufsize',
    '32M',
    '-g',
    String(fps * 2),
    '-pix_fmt',
    'yuv420p',
    '-color_range',
    'tv',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-colorspace',
    'bt709',
    '-movflags',
    '+faststart',
    outMp4,
  );

  return ffmpegArgs;
}

export function spawnFfmpegEncoder({ fps, fast, watermarkPath, outMp4 }) {
  const ffmpegArgs = buildFfmpegArgs({ fps, fast, watermarkPath, outMp4 });
  const proc = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffmpegStderr = '';
  proc.stderr.on('data', (chunk) => {
    ffmpegStderr += chunk.toString();
  });

  const done = new Promise((res, rej) => {
    proc.on('close', (code) => {
      if (code === 0) res();
      else rej(new Error(`ffmpeg exited with code ${code}:\n${ffmpegStderr}`));
    });
  });

  return { proc, done };
}

export function writePipe(stream, buffer) {
  return new Promise((res, rej) => {
    const ok = stream.write(buffer, (err) => {
      if (err) rej(err);
    });
    if (ok) {
      res();
    } else {
      stream.once('drain', res);
    }
  });
}
