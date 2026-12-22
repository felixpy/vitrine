import { useSceneInspector } from '@engine/core/inspector';
import { CameraSwitcher } from '@components/CameraSwitcher';
import { SceneHud, useSceneRuntime } from '@engine/core/SceneContext';
import { type ThreeWebGPUContext, ThreeWebGPUViewport } from '@engine/three/ThreeWebGPUViewport';
import { useCallback, useState } from 'react';
import { NoToneMapping } from 'three/webgpu';
import { shotKey, shots } from './framing';
import { startOptions, type Options } from './options';
import { openCapital } from './scene';

const cameraMenu = shots.map(({ name }, i) => ({
  number: i + 1,
  title: name,
  shortcut: shotKey(i),
  detail: i >= 3,
}));

export default function JadeCapital() {
  const runtime = useSceneRuntime();
  const [message, setMessage] = useState('');
  const [activeView, setView] = useState<number | null>(1);
  function selectView(index: number) {
    const select = runtime.viewportControls.getDirectorActions().setShot as
      | ((n: number) => boolean)
      | undefined;
    select?.(index);
  }
  const params = useSceneInspector<Options>({
    title: 'Controls',
    defaults: startOptions,
    sections: [
      {
        id: 'views',
        title: 'Viewpoints',
        controls: [
          { type: 'toggle', key: 'sequence', label: 'Auto advance', hint: 'T' },
          ...shots.map((view, i) => ({
            type: 'action' as const,
            id: 'shot-' + i,
            label: view.name,
            hint: shotKey(i),
            onClick: () => selectView(i + 1),
          })),
        ],
      },
      {
        id: 'atmosphere',
        title: 'Morning light',
        controls: [
          { type: 'toggle', key: 'spirit', label: 'Cloud spirit' },
          {
            type: 'slider',
            key: 'nebula',
            label: 'Whale starlight',
            min: 0,
            max: 1,
            step: 0.05,
          },
          {
            type: 'slider',
            key: 'translucency',
            label: 'Whale translucency',
            min: 0,
            max: 1,
            step: 0.05,
          },
          {
            type: 'slider',
            key: 'cloudHeight',
            label: 'Cloud level',
            min: -76,
            max: 65,
            step: 1,
            unit: 'm',
          },
          {
            type: 'slider',
            key: 'wind',
            label: 'Cloud drift',
            min: 0,
            max: 3,
            step: 0.05,
            unit: '×',
          },
          {
            type: 'slider',
            key: 'exposure',
            label: 'Exposure',
            min: -1.5,
            max: 1.5,
            step: 0.05,
            unit: ' EV',
          },
        ],
      },
    ],
  });
  const setup = useCallback(
    async (ctx: ThreeWebGPUContext) => {
      if (!ctx.isWebGPU) {
        setMessage(
          'Jade Capital needs WebGPU. Open it in a browser with hardware acceleration enabled.',
        );
        return {};
      }
      try {
        return await openCapital(ctx, runtime, params, setView);
      } catch (error) {
        if (!ctx.disposables.isDisposed && !ctx.signal.aborted) {
          console.error('[Jade Capital]', error);
          setMessage('The city could not load. Check your connection and reload this page.');
        }
        return {};
      }
    },
    [runtime, params],
  );
  if (message)
    return (
      <output className="grid h-full place-items-center p-8 text-sm text-white">{message}</output>
    );
  return (
    <>
      <ThreeWebGPUViewport
        setup={setup}
        reversedDepthBuffer
        cameraNear={0.12}
        cameraFar={36000}
        cameraFov={55}
        antialias={false}
        toneMapping={NoToneMapping}
      />
      <SceneHud>
        <CameraSwitcher
          views={cameraMenu}
          moreLabel="More views"
          active={activeView}
          onSelect={selectView}
        />
      </SceneHud>
    </>
  );
}
