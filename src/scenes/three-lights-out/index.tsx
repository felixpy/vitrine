import { CameraSwitcher } from '@components/CameraSwitcher';
import { useSceneInspector } from '@engine/core/inspector';
import { SceneHud, useSceneRuntime } from '@engine/core/SceneContext';
import { type ThreeWebGPUContext, ThreeWebGPUViewport } from '@engine/three/ThreeWebGPUViewport';
import { useCallback, useState } from 'react';
import { NeutralToneMapping } from 'three/webgpu';
import { cameraMenu, createCamera } from './camera';
import { bedroomListener, createBedroomAudio } from './audio';
import { mixDefaults } from './mix';
import { Bedtime, type Beat } from './clock';
import { Combo } from './combo';
import { createImpact } from './impact';
import { createSeasons } from './seasons';
import { createRecords } from './records';
import { PunchRecord } from './PunchRecord';
import { defaults as lightingDefaults, lightRoom } from './lighting';
import { createPerformance } from './performance';

const defaults = { ...lightingDefaults, ...mixDefaults };

export default function LightsOut() {
  const runtime = useSceneRuntime();
  const { viewportControls: controls } = runtime;
  const [records] = useState(createRecords);
  const [view, setView] = useState<number | null>(1);
  const select = (number: number) => {
    const action = controls.getDirectorActions().setShot as ((n: number) => void) | undefined;
    action?.(number);
  };
  const params = useSceneInspector({
    title: 'Lights Out',
    defaults,
    sections: [
      {
        id: 'room',
        title: 'Bedroom',
        controls: [
          { type: 'slider', key: 'pulled', label: 'Pull back duvet', min: 0, max: 1, step: 0.01 },
          { type: 'toggle', key: 'rig', label: 'Show skeleton' },
          { type: 'slider', key: 'lamp', label: 'Bedside lamp', min: 0.1, max: 2, step: 0.05 },
          { type: 'slider', key: 'wash', label: 'Room light', min: 0, max: 2, step: 0.05 },
          { type: 'slider', key: 'exposure', label: 'Exposure', min: 0.45, max: 1.75, step: 0.05 },
          { type: 'toggle', key: 'shadows', label: 'Cast shadows' },
        ],
      },
      {
        id: 'audio',
        title: 'Sound',
        controls: [
          { type: 'slider', key: 'music', label: 'Music', min: 0, max: 1, step: 0.01 },
          { type: 'slider', key: 'effects', label: 'Effects', min: 0, max: 1, step: 0.01 },
          { type: 'slider', key: 'ambience', label: 'Ambience', min: 0, max: 1, step: 0.01 },
        ],
      },
      {
        id: 'holidays',
        title: 'Holiday preview',
        defaultOpen: false,
        controls: (
          [
            ['auto', 'Use local date'],
            ['off', 'Everyday'],
            ['christmas', 'Christmas'],
            ['new-year', 'New Year'],
            ['spring', 'Lunar New Year'],
          ] as const
        ).map(([id, label]) => ({
          type: 'action',
          id: 'holiday-' + id,
          label,
          onClick: () => {
            const preview = controls.getDirectorActions().setHoliday as
              | ((mode: string) => void)
              | undefined;
            preview?.(id);
          },
        })),
      },
      {
        id: 'shots',
        title: 'Cameras',
        controls: cameraMenu.map(({ title, number, shortcut }) => ({
          type: 'action',
          id: 'shot-' + number,
          label: title,
          hint: shortcut,
          onClick: () => select(number),
        })),
      },
    ],
  });
  const setup = useCallback(
    async (ctx: ThreeWebGPUContext) => {
      const { disposables } = ctx;
      controls.setRenderBudget({ pixels: 2_680_000, minDpr: 0.8, maxDpr: 2 });
      disposables.add(() => controls.setRenderBudget(undefined));
      const audio = createBedroomAudio(bedroomListener(ctx.camera, () => params.pulled));
      const syncPause = () => audio.pause(controls.state.paused || document.hidden);
      disposables.add(audio.dispose);
      disposables.add(controls.registerSoundscape(audio.soundscape));
      disposables.add(controls.subscribe(syncPause));
      disposables.listen(document, 'visibilitychange', syncPause);
      syncPause();
      disposables.add(records.connect());
      const seasons = createSeasons(ctx, audio.setHoliday);
      disposables.add(seasons.dispose);
      disposables.listen(document, 'visibilitychange', () => {
        if (!document.hidden) void seasons.refresh();
      });
      let combo = new Combo(records);
      const onBeat = (beat: Beat) => {
        combo.accept(beat, seasons.read());
        audio.accent(beat, combo);
        if (beat.type === 'loop') void seasons.refresh();
      };
      let clock = new Bedtime(onBeat);
      const tap = (timeStamp: number) => clock.tap(true, timeStamp);
      const decorated = seasons.active;
      const camera = createCamera(ctx, tap, setView, () => params.pulled, decorated);
      let wasDecorated = decorated();
      let previousDuvet = params.pulled;
      const play = await createPerformance(ctx.scene, ctx.camera);
      disposables.add(play.dispose);
      if (ctx.signal.aborted) return {};
      const impact = createImpact(ctx, play.face);
      const pose = () => {
        play(clock, params.pulled, params.rig, combo.count);
        seasons.update(clock, combo);
        impact(clock, combo);
      };
      // Compile the eyelids and hit effects before the opening pose hides them.
      const render = await lightRoom(ctx, params, camera.focalDistance);
      if (ctx.signal.aborted) return {};
      pose();
      disposables.add(
        controls.registerDirectorActions({
          setShot: camera.select,
          getCamera: camera.read,
          setDuvet: (amount: number) => {
            if (!Number.isFinite(amount)) return;
            params.pulled = Math.max(0, Math.min(1, amount));
            runtime.inspectorStore.notifyMutation();
          },
          setRig: (enabled: boolean) => {
            params.rig = enabled;
            runtime.inspectorStore.notifyMutation();
          },
          setLiveClock: (enabled: boolean) => {
            clock.liveClock = enabled;
          },
          setHoliday: seasons.select,
          tap: () => clock.tap(false),
          getBedtime: () => ({
            time: clock.time,
            elapsed: clock.elapsed,
            combo: combo.count,
            surprise: combo.sinceSurprise(clock.elapsed, seasons.read()),
            result: combo.result,
            totalHits: records.read().totalHits,
            bestCombo: records.read().bestCombo,
            holiday: seasons.read(),
            drop: clock.drop,
            strikes: clock.strikes,
            extension: clock.extension,
          }),
        }),
      );
      return {
        update(dt: number) {
          if (runtime.openingTaps?.length) {
            for (const timeStamp of runtime.openingTaps) tap(timeStamp);
            runtime.openingTaps.length = 0;
          }
          if (dt > 0) audio.advance(clock, dt, params);
          if (previousDuvet !== params.pulled || wasDecorated !== decorated()) {
            wasDecorated = decorated();
            previousDuvet = params.pulled;
            camera.place();
          }
          pose();
        },
        resize: camera.place,
        reset() {
          audio.reset();
          combo = new Combo(records);
          clock = new Bedtime(onBeat);
          void seasons.select();
          wasDecorated = decorated();
          Object.assign(params, defaults);
          runtime.inspectorStore.notifyMutation();
          camera.select(1);
          pose();
        },
        render,
      };
    },
    [controls, params, records, runtime],
  );
  return (
    <>
      <ThreeWebGPUViewport
        setup={setup}
        cameraNear={0.085}
        cameraFar={22}
        cameraFov={31}
        toneMapping={NeutralToneMapping}
        antialias={false}
      />
      <SceneHud>
        <div className="flex items-center gap-1 md:gap-2">
          <PunchRecord records={records} />
          <CameraSwitcher views={cameraMenu} active={view} onSelect={select} />
        </div>
      </SceneHud>
    </>
  );
}
