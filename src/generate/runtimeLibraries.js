'use strict';

const RUNTIME_LIBRARIES = {
  scripts: [
    {
      name: 'React',
      url: 'https://cdn.jsdelivr.net/npm/react@18.2.0/umd/react.production.min.js',
      package: 'react',
      version: '18.2.0',
      global: 'React',
      use: 'component-style scene structure when a visual benefits from reusable UI primitives',
    },
    {
      name: 'ReactDOM',
      url: 'https://cdn.jsdelivr.net/npm/react-dom@18.2.0/umd/react-dom.production.min.js',
      package: 'react-dom',
      version: '18.2.0',
      global: 'ReactDOM',
      use: 'mounting React scenes; pair with React',
    },
    {
      name: 'Babel standalone',
      url: 'https://cdn.jsdelivr.net/npm/@babel/standalone@7.24.7/babel.min.js',
      package: '@babel/standalone',
      version: '7.24.7',
      global: 'Babel',
      use: 'runtime JSX transform for Claude Design-style text/babel scenes',
    },
    {
      name: 'GSAP',
      url: 'https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js',
      package: 'gsap',
      version: '3.12.5',
      global: 'gsap',
      use: 'high-control timelines, staggers, counters, path motion, and polished choreography',
    },
    {
      name: 'anime.js',
      url: 'https://cdn.jsdelivr.net/npm/animejs@3.2.2/lib/anime.min.js',
      package: 'animejs',
      version: '3.2.2',
      global: 'anime',
      use: 'lightweight timelines, SVG/path drawing, and staggered motion',
    },
    {
      name: 'Chart.js',
      url: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js',
      package: 'chart.js',
      version: '4.4.7',
      global: 'Chart',
      use: 'data-backed charts when a brief or attachment includes numbers',
    },
    {
      name: 'D3',
      url: 'https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js',
      package: 'd3',
      version: '7.9.0',
      global: 'd3',
      use: 'custom data visualization, scales, shapes, layouts, and SVG generation',
    },
    {
      name: 'Three.js',
      url: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js',
      package: 'three',
      version: '0.160.0',
      global: 'THREE',
      use: 'select 3D/depth moments when the brief benefits from WebGL',
    },
    {
      name: 'Lottie',
      url: 'https://cdn.jsdelivr.net/npm/lottie-web@5.12.2/build/player/lottie.min.js',
      package: 'lottie-web',
      version: '5.12.2',
      global: 'lottie',
      use: 'inline JSON vector animation playback when generated directly in the source',
    },
  ],
  styles: [],
};

function runtimeLibraryPrompt() {
  const rows = RUNTIME_LIBRARIES.scripts.map((lib) =>
    `- ${lib.name} (${lib.global}): ${lib.url}\n  Use for: ${lib.use}.`
  );
  return [
    'CREATIVE RUNTIME LIBRARIES',
    'These are available to every generated visual regardless of design system. Use them when they improve craft, but do not force them when plain HTML/CSS/SVG is better.',
    ...rows,
  ].join('\n');
}

module.exports = { RUNTIME_LIBRARIES, runtimeLibraryPrompt };
