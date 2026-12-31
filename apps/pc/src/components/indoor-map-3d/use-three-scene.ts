import type { Object3D, PerspectiveCamera, Scene, Vector3 } from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";

import type { ThreeBundle } from "./three-loader";
import type { FloorLabelAnchor } from "./use-build-geometry";

export interface ThreeScene {
  bundle: ThreeBundle;
  scene: Scene;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  /** 标签渲染器：楼层名与图元名的 DOM 覆盖层。 */
  labelRenderer: CSS2DRenderer;
  /** WebGL 画布：拾取时按它换算屏幕坐标。 */
  canvas: HTMLCanvasElement;
  /**
   * 把相机飞到给定中心与尺度，同时重设缩放边界。
   * `half` 是目标包围盒的半边长，取景按八个角点逐个求所需距离，
   * 低仰角下叠层的竖向高度会挤占画面，只按水平半径算必然被裁。
   * `elevation` 可覆盖默认俯角：看全貌要压低，看单个图元要抬高。
   */
  frame: (center: Vector3, half: Vector3, elevation?: number) => void;
  /** 主动重算尺寸；容器从隐藏恢复时由调用方触发。 */
  resize: () => void;
  /** 登记需要绕 Y 轴朝向相机的标识牌，几何重建后由调用方整体替换。 */
  setBillboards: (targets: Object3D[]) => void;
  /** 登记楼层名标签：水平位置每帧跟着相机方位重算，几何重建后整体替换。 */
  setFloorLabels: (targets: FloorLabelAnchor[]) => void;
  dispose: () => void;
}

const CAMERA_FOV = 50;
const POLAR_MIN = 0.1;
/** 允许的最小仰角（相机离水平面）：再低各层就完全叠在一起，什么都看不出来。 */
const POLAR_MAX = 1.3;
/**
 * 初始仰角：俯视角度越大，楼板自身在屏幕上占的高度越多（约 `进深 * tan(仰角)`），
 * 会整块盖住下面一层；压到 20° 上下，层间空气才露得出来。
 */
const FRAME_ELEVATION = 0.3;
/** 水平方位：从 +x/+z 的对角方向看，四面都能看到一半，最像「总览」。 */
const FRAME_AZIMUTH = Math.PI / 4;
/** 取景留白：目标不顶到画布边缘。 */
const FRAME_MARGIN = 1.02;
/** 楼层名标签离楼板轮廓的水平间距（米）：贴外沿但不相贴。 */
export const FLOOR_LABEL_GAP = 2.5;

/**
 * 场景生命周期：渲染器、相机、轨道控制、渲染循环与尺寸观察。
 * 容器尺寸为 0（`display:none`）时暂停渲染循环，恢复后自动续跑。
 */
export function createThreeScene(bundle: ThreeBundle, host: HTMLElement): ThreeScene {
  const three = bundle.three;

  const scene = new three.Scene();
  scene.background = new three.Color("#f2f5f9");

  /** 半球光 + 平行光：只为让体块有明暗层次，不做阴影与材质调优。 */
  const hemi = new three.HemisphereLight(0xffffff, 0xc8d2e4, 1.35);
  scene.add(hemi);
  const sun = new three.DirectionalLight(0xffffff, 0.75);
  sun.position.set(60, 120, 40);
  scene.add(sun);

  const camera = new three.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 5000);
  camera.position.set(0, 80, 80);

  const renderer = new three.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.style.display = "block";
  host.appendChild(renderer.domElement);

  const labelRenderer = new bundle.CSS2DRenderer();
  Object.assign(labelRenderer.domElement.style, {
    position: "absolute",
    top: "0",
    left: "0",
    pointerEvents: "none"
  });
  host.appendChild(labelRenderer.domElement);

  const controls = new bundle.OrbitControls(camera, renderer.domElement);
  controls.minPolarAngle = POLAR_MIN;
  controls.maxPolarAngle = POLAR_MAX;
  controls.screenSpacePanning = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  let raf = 0;
  let running = false;
  let width = 0;
  let height = 0;
  /** 绕 Y 轴朝向相机的标识牌：每帧按相机水平方位转，俯仰不动。 */
  let billboards: Object3D[] = [];
  /** 楼层名标签：水平位置每帧按相机方位贴到屏幕右侧轮廓之外。 */
  let floorLabels: FloorLabelAnchor[] = [];
  /** 复用的取世界坐标容器，避免每帧为每块牌新建向量。 */
  const worldPos = new three.Vector3();

  function faceBillboards() {
    if (billboards.length === 0) return;
    const cameraX = camera.position.x;
    const cameraZ = camera.position.z;
    for (const board of billboards) {
      board.getWorldPosition(worldPos);
      board.rotation.y = Math.atan2(cameraX - worldPos.x, cameraZ - worldPos.z);
    }
  }

  function setBillboards(targets: Object3D[]) {
    billboards = targets;
    faceBillboards();
  }

  /**
   * 把楼层名标签摆到「屏幕右外沿」。
   *
   * 标签锚点不能用固定世界坐标：相机一绕方位，固定点就会滑到楼体里侧。
   * 这里每帧取屏幕右方向 `cross(视线, 世界up)` 的水平分量，再按楼板矩形在该方向上的
   * 支撑半径（`|rx|*半宽 + |rz|*半深`）把标签推到轮廓之外——支撑半径是矩形在给定方向
   * 上的最大投影，取它才能保证任何方位角下标签都贴在外沿而不压住楼板。
   *
   * 半径必须取**所有层的最大值**而不是各层自己的：①各层共用同一个水平半径，
   * 投影到屏幕才落在同一条竖直线上；②尺寸小的楼层若用自己的半径，标签会缩进
   * 别层的轮廓投影里被盖住。
   */
  function placeFloorLabels() {
    if (floorLabels.length === 0) return;
    const viewX = controls.target.x - camera.position.x;
    const viewZ = controls.target.z - camera.position.z;
    const length = Math.hypot(viewX, viewZ);
    /** 正俯视时视线水平分量为零，此时右方向无定义，保持上一帧位置即可。 */
    if (length < 1e-6) return;
    const rightX = -viewZ / length;
    const rightZ = viewX / length;
    const absX = Math.abs(rightX);
    const absZ = Math.abs(rightZ);
    let reach = 0;
    for (const anchor of floorLabels) {
      reach = Math.max(reach, absX * anchor.halfWidth + absZ * anchor.halfDepth);
    }
    reach += FLOOR_LABEL_GAP;
    for (const anchor of floorLabels) {
      anchor.label.position.set(rightX * reach, anchor.y, rightZ * reach);
    }
  }

  function setFloorLabels(targets: FloorLabelAnchor[]) {
    floorLabels = targets;
    placeFloorLabels();
  }

  function loop() {
    raf = window.requestAnimationFrame(loop);
    controls.update();
    faceBillboards();
    placeFloorLabels();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }

  function start() {
    if (running) return;
    running = true;
    loop();
  }

  function stop() {
    running = false;
    if (raf !== 0) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  /** 最近一次取景请求：画布宽高比变化后要按新比例重算距离，否则内容会缩成一小块。 */
  let lastFrame: { center: Vector3; half: Vector3; elevation?: number; aspect: number } | null = null;

  function resize() {
    const nextWidth = host.clientWidth;
    const nextHeight = host.clientHeight;
    if (nextWidth <= 0 || nextHeight <= 0) {
      stop();
      return;
    }
    start();
    if (nextWidth === width && nextHeight === height) return;
    width = nextWidth;
    height = nextHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    labelRenderer.setSize(width, height);
    if (lastFrame && Math.abs(lastFrame.aspect - camera.aspect) > 1e-3) {
      const { center, half, elevation } = lastFrame;
      frame(center, half, elevation);
    }
  }

  /**
   * 把包围盒完整框进画面，并让内容在画面正中。
   * 透视下近端角点被放大、远端被缩小，只按「刚好不裁切」退距离会把整栋楼压在画面下半部：
   * 所以先对每个候选距离求「让投影上下左右对称」的横向偏移，再二分收紧距离，
   * 直到在居中状态下刚好填满画面。
   */
  function frame(center: Vector3, half: Vector3, elevation?: number) {
    const elev = elevation ?? FRAME_ELEVATION;
    const cosElev = Math.cos(elev);
    const sinElev = Math.sin(elev);
    const dir = new three.Vector3(
      Math.cos(FRAME_AZIMUTH) * cosElev,
      sinElev,
      Math.sin(FRAME_AZIMUTH) * cosElev
    );
    const up = new three.Vector3(
      -sinElev * Math.cos(FRAME_AZIMUTH),
      cosElev,
      -sinElev * Math.sin(FRAME_AZIMUTH)
    );
    /** 屏幕右方向 = cross(视线方向, 上方向)：相机看向 -dir 时右方为 (+x, -z)。 */
    const right = new three.Vector3(Math.cos(FRAME_AZIMUTH), 0, -Math.sin(FRAME_AZIMUTH));
    const tanHalfFovY = Math.tan((CAMERA_FOV / 2) * Math.PI / 180);
    const tanHalfFovX = tanHalfFovY * (camera.aspect || 1);
    const corners: Vector3[] = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          corners.push(new three.Vector3(half.x * sx, half.y * sy, half.z * sz));
        }
      }
    }
    const span = Math.max(half.length(), 1);

    /**
     * 给定距离，求沿某轴的偏移量使投影在该轴上对称。
     * 偏移垂直于视线，不改变各点深度；判据为投影极值之和为零，二分求解。
     */
    function centerOffset(axis: Vector3, tanHalf: number, distance: number): number {
      const bound = span * 2;
      let low = -bound;
      let high = bound;
      for (let step = 0; step < 40; step += 1) {
        const guess = (low + high) / 2;
        let maxNdc = Number.NEGATIVE_INFINITY;
        let minNdc = Number.POSITIVE_INFINITY;
        for (const corner of corners) {
          const depth = distance - corner.dot(dir);
          const ndc = (corner.dot(axis) + guess) / (tanHalf * Math.max(depth, 1e-6));
          maxNdc = Math.max(maxNdc, ndc);
          minNdc = Math.min(minNdc, ndc);
        }
        if (maxNdc + minNdc > 0) high = guess;
        else low = guess;
      }
      return (low + high) / 2;
    }

    /** 居中后的投影最大归一化偏移：<= 1 表示没有超出画面。 */
    function measure(distance: number) {
      const shiftY = centerOffset(up, tanHalfFovY, distance);
      const shiftX = centerOffset(right, tanHalfFovX, distance);
      let extentX = 0;
      let extentY = 0;
      for (const corner of corners) {
        const depth = distance - corner.dot(dir);
        if (depth <= 1e-6) return { shiftX, shiftY, extentX: Infinity, extentY: Infinity };
        extentX = Math.max(extentX, Math.abs((corner.dot(right) + shiftX) / (tanHalfFovX * depth)));
        extentY = Math.max(extentY, Math.abs((corner.dot(up) + shiftY) / (tanHalfFovY * depth)));
      }
      return { shiftX, shiftY, extentX, extentY };
    }

    /** 不平移时的最小不裁切距离：作为二分上界，必然能装下内容。 */
    let upper = span * 0.6;
    for (const corner of corners) {
      upper = Math.max(
        upper,
        corner.dot(dir) + Math.abs(corner.dot(up)) * FRAME_MARGIN / tanHalfFovY,
        corner.dot(dir) + Math.abs(corner.dot(right)) * FRAME_MARGIN / tanHalfFovX
      );
    }
    let lower = span * 0.4;
    for (let step = 0; step < 48; step += 1) {
      const middle = (lower + upper) / 2;
      const probe = measure(middle);
      if (Math.max(probe.extentX, probe.extentY) <= 1 / FRAME_MARGIN) upper = middle;
      else lower = middle;
    }
    const fitted = measure(upper);

    const target = center
      .clone()
      .sub(up.clone().multiplyScalar(fitted.shiftY))
      .sub(right.clone().multiplyScalar(fitted.shiftX));
    camera.position.copy(target).addScaledVector(dir, upper);
    /**
     * 近裁面不能贴着 0：深度缓冲精度约为 `视距² / (近裁面 * 2^24)`，
     * 近裁面取 `视距/1000` 时，二百多米视距处的精度只有一两厘米，
     * 与楼板、地板、网格线之间那点错开量同量级，相机一动就在两者间跳采样，
     * 表现为整层地板闪。抬到 `视距/200` 后精度降到毫米级，错开量才真正起作用。
     */
    camera.near = Math.max(upper / 200, 0.5);
    camera.far = upper * 12;
    camera.updateProjectionMatrix();
    controls.target.copy(target);
    controls.minDistance = span * 0.2;
    controls.maxDistance = span * 8;
    controls.update();
    lastFrame = {
      center: center.clone(),
      half: half.clone(),
      elevation,
      aspect: camera.aspect
    };
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(host);
  resize();

  function dispose() {
    stop();
    billboards = [];
    floorLabels = [];
    observer.disconnect();
    controls.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    labelRenderer.domElement.remove();
  }

  return {
    bundle,
    scene,
    camera,
    controls,
    labelRenderer,
    canvas: renderer.domElement,
    frame,
    resize,
    setBillboards,
    setFloorLabels,
    dispose
  };
}