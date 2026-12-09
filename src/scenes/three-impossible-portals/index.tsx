import { useSceneInspector } from '@engine/core/inspector';
import { useSceneRuntime } from '@engine/core/scene-context';
import { type ThreeWebGPUContext, ThreeWebGPUViewport } from '@engine/three/ThreeWebGPUViewport';
import { Button } from '@ui-sdk/react/button';
import { useCallback, useEffect, useRef } from 'react';
import {
  createThreeImpossiblePortalsScene,
  DEFAULT_PORTAL_PARAMS,
  PORTAL_SHOTS,
  type ThreeImpossiblePortalsHandle,
  type ThreeImpossiblePortalsParams,
} from './scene';

function PortalNavigationSection({ onShot }: { onShot: (shotId: number) => void }) {
  return (
    <div className="space-y-2.5 pt-1">
      <div className="grid grid-cols-2 gap-1.5">
        {PORTAL_SHOTS.map((shot) => (
          <Button
            key={shot.id}
            onClick={() => onShot(shot.id)}
            className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-[#cfd6e3] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white"
          >
            <span className="truncate">{shot.label}</span>
            <span className="font-mono text-[9.5px] text-[#6d7687]">{shot.id}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

export default function ThreeImpossiblePortalsPage() {
  const { viewportControls } = useSceneRuntime();
  const handleRef = useRef<ThreeImpossiblePortalsHandle | null>(null);

  const params = useSceneInspector<ThreeImpossiblePortalsParams>({
    title: 'Impossible Portals',
    defaults: DEFAULT_PORTAL_PARAMS,
    presets: [
      {
        id: 'station',
        label: 'Midnight Station',
        values: {
          bloomIntensity: 0.28,
          rainIntensity: 1.0,
          realmMotion: 1.0,
          frameAccent: 1.0,
        },
      },
      {
        id: 'storm',
        label: 'Heavy Rainstorm',
        values: {
          bloomIntensity: 0.44,
          rainIntensity: 1.45,
          realmMotion: 1.15,
          frameAccent: 1.25,
        },
      },
      {
        id: 'showcase',
        label: '360° Showcase',
        values: {
          bloomIntensity: 0.38,
          rainIntensity: 0.9,
          realmMotion: 1.0,
          frameAccent: 1.05,
          turntable: true,
        },
      },
    ],
    sections: [
      {
        id: 'atmosphere',
        title: 'HDR Bloom & Rain',
        controls: [
          {
            type: 'slider',
            key: 'bloomIntensity',
            label: 'Bloom strength',
            min: 0,
            max: 1.2,
            step: 0.02,
          },
          {
            type: 'slider',
            key: 'rainIntensity',
            label: 'Compute rain',
            min: 0,
            max: 1.8,
            step: 0.05,
            unit: '×',
          },
          {
            type: 'slider',
            key: 'frameAccent',
            label: 'Portal trim glow',
            min: 0.2,
            max: 2.0,
            step: 0.05,
            unit: '×',
          },
        ],
      },
      {
        id: 'motion',
        title: 'Motion & Stage',
        controls: [
          {
            type: 'toggle',
            key: 'doorSpin',
            label: 'Slow portal rotation',
          },
          {
            type: 'slider',
            key: 'doorSpinSpeed',
            label: 'Door spin speed',
            min: 0.05,
            max: 1.0,
            step: 0.02,
            unit: 'rad/s',
          },
          {
            type: 'slider',
            key: 'realmMotion',
            label: 'Simulation speed',
            min: 0,
            max: 2.2,
            step: 0.05,
            unit: '×',
          },
          {
            type: 'toggle',
            key: 'turntable',
            label: '360° camera orbit',
          },
        ],
      },
    ],
    extensions: [
      {
        id: 'portal-nav',
        title: 'Camera Shots',
        placement: 'section',
        defaultOpen: true,
        render: () => (
          <PortalNavigationSection onShot={(shotId) => handleRef.current?.setShot(shotId)} />
        ),
      },
    ],
  });

  useEffect(() => {
    return viewportControls.registerDirectorActions({
      setShot: (shotId: number) => handleRef.current?.setShot(shotId),
      setCamera: (pos: [number, number, number], target: [number, number, number]) =>
        handleRef.current?.setCamera(pos, target),
      setDoorYaw: (yaw: number) => handleRef.current?.setDoorYaw(yaw),
      setLoopPeriod: (periodSimSec: number, startDoorYaw?: number) =>
        handleRef.current?.setLoopPeriod(periodSimSec, startDoorYaw),
      setParticlesVisible: (visible: boolean) => handleRef.current?.setParticlesVisible(visible),
      getActiveRealm: () => handleRef.current?.getActiveRealm(),
    });
  }, [viewportControls]);

  const setup = useCallback(
    async (ctx: ThreeWebGPUContext) => {
      const handle = await createThreeImpossiblePortalsScene(ctx, params, viewportControls);
      handleRef.current = handle;
      return handle.controller;
    },
    [params, viewportControls],
  );

  return (
    <ThreeWebGPUViewport
      setup={setup}
      maxDpr={2}
      cameraFov={26}
      cameraNear={0.12}
      cameraFar={220}
      toneMappingExposure={1.08}
    />
  );
}
