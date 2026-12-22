import { viewpoints } from './viewpoints';
import { makePlan } from './layout';
import { frameView } from './framing';
import { workshop } from './workshop';
import { footfall } from './footfall';
import { eaveBells } from './bells';
import { locationSound } from './sound';
import { loadShade, loadSun } from './shade';
import { viewResolution } from './resolution';
import { loadCompressedGLB } from '@engine/three/asset-loader';
import type { SceneRuntimeContextValue } from '@engine/core/SceneContext';
import type { ThreeWebGPUContext, ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import { cloudSpirit } from './spirit';
import { loadVisitors } from './residents';
import { migration } from './migration';
import { springs } from './springs';
import { atmosphere, cityBuffer } from './atmosphere';
import { buildCapital } from './capital';
import { terracePines } from './pines';
import { cloudFields } from './cloud-field';
import { loadOrnament, morning, surfaces } from './materials';
import { loadFinishes } from './mineral';
import { type Options, startOptions } from './options';

export async function openCapital(
  ctx: ThreeWebGPUContext,
  runtime: SceneRuntimeContextValue,
  params: Options,
  onViewChange: (view: number | null) => void,
): Promise<ThreeWebGPUController> {
  const { disposables, renderer } = ctx;
  const controls = runtime.viewportControls;
  async function advance(ratio: number) {
    controls.setLoadingProgress(ratio);
    await new Promise<void>((done) => window.setTimeout(done, 0));
    return !ctx.signal.aborted;
  }
  const setBudget = (pixels: number) =>
    controls.setRenderBudget({ pixels, minDpr: 0.36, maxDpr: 2 });
  const resolution = viewResolution(setBudget);
  setBudget(resolution.pixels());
  controls.setLoadingProgress(0.06);
  disposables.add(() => {
    controls.setRenderBudget(undefined);
    controls.setLoadingProgress(null);
  });
  const ornament = loadOrnament(ctx);
  const stock = loadFinishes(ctx);
  const feet = footfall();
  const occlusion = loadShade();
  const buildings = workshop(ctx.signal, occlusion, (progress) =>
    controls.setLoadingProgress(0.09 + 0.592 * progress),
  );
  const people = loadVisitors(ctx, ornament, feet, occlusion);
  const dragon = loadCompressedGLB('/assets/three-jade-capital/dragon.glb', disposables);
  const sculpts = loadCompressedGLB('/assets/three-jade-capital/migration.glb', disposables);
  const pine = loadCompressedGLB('/assets/three-jade-capital/pine.glb', disposables);
  const sunlight = loadSun().then((texture) => disposables.track(texture));
  const plan = makePlan();
  const fields = cloudFields(ctx, plan);
  const requested = new URLSearchParams(window.location.search).get('shot');
  const start = requested === '0' ? 10 : Number(requested) || 1;
  const target = cityBuffer(ctx);
  const prime = Promise.all([ornament, dragon, people, occlusion, sunlight, stock, sculpts]).then(
    async ([atlas, carving, residents, { masonry }, sunMap, finishes, animals]) => {
      if (!residents || ctx.signal.aborted) return;
      const light = morning(ctx, sunMap, feet);
      const { stone, skyline } = surfaces(fields, atlas, feet, finishes);
      const bells = eaveBells(ctx, stone);
      const flow = springs(ctx, stone, fields, target.depth, carving);
      const wildlife = migration(ctx, fields, target.depth, flow.waterScene, animals);
      // Compile the lit stone, instanced fittings and silk while the worker cuts the halls.
      const camera = ctx.camera;
      const pose = frameView(start, camera.aspect) ?? frameView(1, camera.aspect)!;
      camera.position.fromArray(pose.eye);
      camera.lookAt(...pose.aim);
      camera.updateMatrixWorld(true);
      light();
      flow.update(0, params.cloudHeight, 0);
      residents.advance(0);
      residents.update(0);
      renderer.setRenderTarget(target.opaque);
      try {
        await renderer.compileAsync(ctx.scene, camera);
      } finally {
        renderer.setRenderTarget(null);
      }
      return {
        light,
        stone,
        skyline,
        bells,
        flow,
        wildlife,
        residents,
        tables: masonry,
        sunMap,
        mineral: finishes.profile,
      };
    },
  );
  const [ready, assembly, planting] = await Promise.all([prime, buildings, pine]);
  if (!ready || ctx.signal.aborted) return {};
  const { light, stone, skyline, bells, flow, wildlife, residents, tables, sunMap, mineral } =
    ready;
  const city = buildCapital(ctx, stone, skyline, tables, assembly, plan);
  const trees = terracePines(ctx, planting);
  if (!(await advance(0.781))) return {};
  let weather = 0,
    seconds = 0;
  const sound = locationSound(ctx, runtime, params);
  const wisp = cloudSpirit(fields, params);
  const air = atmosphere(
    ctx,
    fields,
    params,
    wisp,
    target,
    flow.waterScene,
    resolution,
    sunMap,
    mineral,
  );
  const nav = viewpoints(
    ctx,
    params,
    () => runtime.inspectorStore.notifyMutation(),
    (view) => {
      light();
      city.update();
      air.invalidate();
      wildlife.visit(view, seconds);
      onViewChange(view);
    },
  );
  const { setShot } = nav;
  if (!setShot(start)) setShot(1);
  function update(dt: number) {
    weather += params.wind * dt;
    seconds += dt;
    residents.advance(seconds);
    if (nav.update(dt)) city.update();
    wisp.update(seconds);
    flow.update(seconds, params.cloudHeight, weather);
    wildlife.update(seconds, weather, params);
    sound.update(seconds);
    bells(weather, dt, sound.bell);
    residents.update(seconds, dt, params.spirit ? wisp.center : undefined);

    ctx.setTelemetryExtra({ entities: city.count(), entityLabel: 'Visible sections' });
  }
  function reset() {
    seconds = weather = 0;
    wildlife.reset();
    Object.assign(params, startOptions);
    runtime.inspectorStore.notifyMutation();
    setShot(1);
  }
  let triangles = 0,
    draws = 0;
  function render() {
    trees(weather);
    air.render(weather, seconds);
    triangles = renderer.info.render.triangles;
    draws = renderer.info.render.drawCalls;
  }
  disposables.add(
    controls.registerDirectorActions({
      setShot,
      getCamera: nav.getCamera,
      setCamera: nav.setCamera,
      getCapital: () => ({
        visible: city.count(),
        sequence: params.sequence,
        pixels: resolution.pixels(),
        tier: resolution.tier(),
        people: residents.count(),
        wildlife: wildlife.state(),
        halls: city.halls.length,
        triangles,
        draws,
      }),
    }),
  );
  update(0);
  if (!(await advance(0.938))) return {};
  render();
  controls.setLoadingProgress(null);
  return {
    update,
    reset,
    observeFrameTime: resolution.observe,
    resize: () => {
      nav.resize();
      air.resize();
    },
    render,
  };
}
