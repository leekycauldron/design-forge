'use strict';

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const config = require('../config');

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { shell: false, windowsHide: true });
    let stderrTail = '';
    proc.stderr.on('data', (d) => {
      stderrTail = (stderrTail + d.toString()).slice(-4000);
    });
    proc.on('error', (err) => reject(new Error(`ffmpeg failed to start: ${err.message}`)));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderrTail.slice(-1000)}`));
    });
  });
}

// PNG frame sequence -> H.264 MP4. Optional second pass muxes an audio track.
async function encodeFrames(framesDir, fps, outPath, audioPath = null) {
  await runFfmpeg([
    '-y',
    '-framerate', String(fps),
    '-i', path.join(framesDir, 'frame_%06d.png'),
    '-c:v', 'libx264',
    '-preset', config.videoPreset,
    '-crf', String(config.videoCrf),
    '-profile:v', 'high',
    '-tune', 'animation',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outPath,
  ]);

  if (audioPath && fs.existsSync(audioPath)) {
    const muxed = outPath.replace(/\.mp4$/i, '_audio.mp4');
    await runFfmpeg([
      '-y',
      '-i', outPath,
      '-i', audioPath,
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-shortest',
      muxed,
    ]);
    fs.rmSync(outPath, { force: true });
    fs.renameSync(muxed, outPath);
  }
  return outPath;
}

module.exports = { encodeFrames, runFfmpeg };
