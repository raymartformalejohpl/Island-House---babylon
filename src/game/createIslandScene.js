import * as BABYLON from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

const assetUrls = {
  branch: new URL("../assets/brownblock.glb", import.meta.url).href,
  leaf: new URL("../assets/greenblock.glb", import.meta.url).href,
  island: new URL("../assets/island.glb", import.meta.url).href,
  roof: new URL("../assets/redblock.glb", import.meta.url).href,
  wall: new URL("../assets/whiteblock.glb", import.meta.url).href,
  yellow: new URL("../assets/yellowblock.glb", import.meta.url).href
};

const soundUrls = {
  bgMusic: new URL("../assets/sfx/happy_piano_loop.mp3", import.meta.url).href,
  blockage: new URL("../assets/sfx/lever_turn.wav", import.meta.url).href,
  fly: new URL("../assets/sfx/progress_fly.mp3", import.meta.url).href,
  tap: new URL("../assets/sfx/Tap.wav", import.meta.url).href
};

const dirs = {
  up: { x: 0, y: 1, z: 0, visualAngle: 0 },
  down: { x: 0, y: -1, z: 0, visualAngle: Math.PI },
  left: { x: -1, y: 0, z: 0, visualAngle: Math.PI / 2 },
  right: { x: 1, y: 0, z: 0, visualAngle: -Math.PI / 2 }
};

const palette = {
  grass: "#55ba17",
  darkGrass: "#2f8d14",
  sand: "#ffe98b",
  dirt: "#c7782b",
  wall: "#d9d1c2",
  trim: "#f0e8d8",
  roof: "#e52420",
  wood: "#88380f",
  leaf: "#3dad28",
  yellow: "#f1c91c"
};

const blockAssetByColor = {
  [palette.wall]: "wall",
  [palette.trim]: "wall",
  [palette.roof]: "roof",
  [palette.wood]: "branch",
  [palette.leaf]: "leaf",
  [palette.yellow]: "yellow"
};

const blockColorByAsset = {
  branch: palette.wood,
  leaf: palette.leaf,
  roof: palette.roof,
  wall: palette.wall,
  yellow: palette.yellow
};

const blockOrientationOffsetByAsset = {
  yellow: -Math.PI / 2
};

const blockVisualSize = 1.02;

function cellKey(x, y, z) {
  return `${x},${y},${z}`;
}

export function createIslandScene(canvas, callbacks) {
  const engine = new BABYLON.Engine(canvas, true, {
    preserveDrawingBuffer: true,
    stencil: true,
    antialias: true
  }, true);

  const updateRenderResolution = () => {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    engine.setHardwareScalingLevel(1 / pixelRatio);
  };
  updateRenderResolution();

  let scene;
  let blocks = [];
  let occupancy = new Map();
  let busy = false;
  let assetContainers = {};
  let sceneBuildId = 0;
  let sounds = {};
  let bgMusicStarted = false;

  const createAudio = (url, { loop = false, volume = 1 } = {}) => {
    const audio = new Audio(url);
    audio.preload = "auto";
    audio.loop = loop;
    audio.volume = volume;
    return audio;
  };

  const playAudio = (audio) => {
    const playPromise = audio.play();
    if (playPromise?.catch) {
      playPromise.catch(() => {});
    }
  };

  const setupSounds = () => {
    if (sounds.bgMusic) {
      return;
    }

    sounds = {
      bgMusic: createAudio(soundUrls.bgMusic, { loop: true, volume: 0.22 }),
      blockage: createAudio(soundUrls.blockage, { volume: 0.85 }),
      fly: createAudio(soundUrls.fly, { volume: 0.8 }),
      tap: createAudio(soundUrls.tap, { volume: 0.75 })
    };
  };

  const startBgMusic = () => {
    setupSounds();
    if (bgMusicStarted || !sounds.bgMusic) {
      return;
    }

    bgMusicStarted = true;
    playAudio(sounds.bgMusic);
  };

  const playSfx = (name) => {
    setupSounds();
    const sound = sounds[name];
    if (!sound) {
      return;
    }

    sound.currentTime = 0;
    playAudio(sound);
  };

  const stopSounds = () => {
    Object.values(sounds).forEach((sound) => {
      sound.pause();
      sound.currentTime = 0;
    });
  };

  const updateRemaining = () => {
    blocks = blocks.filter((block) => block && !block.isDisposed());
    const count = blocks.filter((block) => !block.metadata?.leaving).length;
    callbacks.onRemainingChange(count);

    if (count === 0) {
      callbacks.onMessage("Cleared. The house and tree blocks are gone.");
    }
  };

  const makeMat = (name, color, roughness = 0.72) => {
    const mat = new BABYLON.StandardMaterial(name, scene);
    const baseColor = BABYLON.Color3.FromHexString(color);
    mat.diffuseColor = baseColor;
    mat.alpha = 1;
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    mat.emissiveColor = new BABYLON.Color3(0, 0, 0);
    mat.specularColor = new BABYLON.Color3(0, 0, 0);
    mat.roughness = roughness;
    return mat;
  };

  const loadAssetContainers = async () => {
    const entries = await Promise.all(
      Object.entries(assetUrls).map(async ([key, url]) => {
        const container = await BABYLON.SceneLoader.LoadAssetContainerAsync("", url, scene);
        return [key, container];
      })
    );
    assetContainers = Object.fromEntries(entries);
  };

  const fitAssetToCell = (root) => {
    const meshes = root.getChildMeshes();
    if (!meshes.length) {
      return;
    }

    root.computeWorldMatrix(true);
    meshes.forEach((mesh) => mesh.computeWorldMatrix(true));

    const bounds = meshes.reduce((acc, mesh) => {
      const box = mesh.getBoundingInfo().boundingBox;
      return {
        min: BABYLON.Vector3.Minimize(acc.min, box.minimumWorld),
        max: BABYLON.Vector3.Maximize(acc.max, box.maximumWorld)
      };
    }, {
      min: new BABYLON.Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY),
      max: new BABYLON.Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY)
    });

    const size = bounds.max.subtract(bounds.min);
    const largestSide = Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(largestSide) || largestSide <= 0) {
      return;
    }

    const center = bounds.min.add(size.scale(0.5));
    const scale = blockVisualSize / largestSide;
    root.getChildren().forEach((node) => {
      if (node.parent === root) {
        node.position.subtractInPlace(center);
      }
    });
    root.scaling.setAll(scale);
  };

  const makeBlockAssetOpaque = (root) => {
    root.getChildMeshes().forEach((mesh) => {
      const material = mesh.material;
      mesh.hasVertexAlpha = false;

      if (!material) {
        return;
      }

      material.alpha = 1;
      material.backFaceCulling = false;
      material.twoSidedLighting = true;

      if ("transparencyMode" in material) {
        material.transparencyMode = BABYLON.Material.MATERIAL_OPAQUE;
      }

      if (material.albedoColor) {
        material.emissiveColor = new BABYLON.Color3(0, 0, 0);
      } else if (material.diffuseColor) {
        material.emissiveColor = new BABYLON.Color3(0, 0, 0);
      }
    });
  };

  const orientBlockAsset = (root, dirName, assetKey) => {
    root.rotation.z = (dirs[dirName]?.visualAngle || 0) + (blockOrientationOffsetByAsset[assetKey] || 0);
  };

  const setMaterialColor = (material, color) => {
    const baseColor = BABYLON.Color3.FromHexString(color);
    material.alpha = 1;
    material.backFaceCulling = false;
    material.twoSidedLighting = true;

    if ("transparencyMode" in material) {
      material.transparencyMode = BABYLON.Material.MATERIAL_OPAQUE;
    }

    if (material.albedoColor) {
      material.albedoColor = baseColor;
      material.emissiveColor = new BABYLON.Color3(0, 0, 0);
    } else {
      material.diffuseColor = baseColor;
      material.emissiveColor = new BABYLON.Color3(0, 0, 0);
    }

    if ("metallic" in material) {
      material.metallic = 0;
    }
    if ("roughness" in material) {
      material.roughness = 0.78;
    }
  };

  const fixIslandMaterials = (root) => {
    const islandColors = {
      Island_Green: palette.grass,
      Island_DarkGreen: palette.darkGrass,
      Island_Sand: palette.sand,
      Island_Brown: palette.dirt,
      Wood_002: "#a96023",
      Waterr: "#05b9d7"
    };

    root.getChildMeshes().forEach((mesh) => {
      const materials = mesh.material?.subMaterials || [mesh.material];
      materials.filter(Boolean).forEach((material) => {
        const color = islandColors[material.name];
        if (color) {
          setMaterialColor(material, color);
        }
      });
      mesh.hasVertexAlpha = false;
    });
  };

  const createAssetNode = (assetKey, name, options = {}) => {
    const container = assetContainers[assetKey];
    if (!container) {
      return null;
    }

    const instance = container.instantiateModelsToScene((sourceName) => `${name}-${sourceName}`, false);
    const root = new BABYLON.TransformNode(name, scene);
    instance.rootNodes.forEach((node) => {
      node.parent = root;
    });
    if (options.fitToCell) {
      fitAssetToCell(root);
      makeBlockAssetOpaque(root);
    }
    if (options.orientToDir) {
      orientBlockAsset(root, options.orientToDir, options.assetKey);
    }
    if (options.fixIslandMaterials) {
      fixIslandMaterials(root);
    }
    return root;
  };

  const applyFallbackBlockColor = (mesh, assetKey) => {
    if (!(mesh instanceof BABYLON.Mesh)) {
      return;
    }

    const color = blockColorByAsset[assetKey];
    if (!color) {
      return;
    }

    if (!mesh.material) {
      mesh.material = makeMat(`${mesh.name}-${assetKey}-mat`, color);
      return;
    }

    setMaterialColor(mesh.material, color);
  };

  const bindBlockPickActions = (mesh) => {
    if (!mesh.metadata?.removable) {
      return;
    }

    const pickMeshes = mesh instanceof BABYLON.Mesh ? [mesh] : mesh.getChildMeshes();
    pickMeshes.forEach((pickMesh) => {
      pickMesh.isPickable = true;
      pickMesh.actionManager = new BABYLON.ActionManager(scene);
      pickMesh.actionManager.registerAction(new BABYLON.ExecuteCodeAction(BABYLON.ActionManager.OnPickTrigger, () => tryRemove(mesh)));
    });
  };

  const swapBlockAsset = (mesh, assetKey, dirName = mesh.metadata?.dirName) => {
    if (!mesh || mesh.isDisposed()) {
      return false;
    }

    if (mesh instanceof BABYLON.Mesh) {
      applyFallbackBlockColor(mesh, assetKey);
      return true;
    }

    const container = assetContainers[assetKey];
    if (!container) {
      return false;
    }

    const position = mesh.position.clone();
    const rotation = mesh.rotation.clone();
    mesh.getChildren().forEach((child) => child.dispose());
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    mesh.scaling.setAll(1);

    const instance = container.instantiateModelsToScene((sourceName) => `${mesh.name}-${assetKey}-${sourceName}`, false);
    instance.rootNodes.forEach((node) => {
      node.parent = mesh;
    });

    fitAssetToCell(mesh);
    makeBlockAssetOpaque(mesh);
    mesh.position.copyFrom(position);
    mesh.rotation.copyFrom(rotation);
    orientBlockAsset(mesh, dirName, assetKey);
    bindBlockPickActions(mesh);
    return true;
  };

  const restoreBlockAsset = (mesh) => {
    const assetKey = mesh?.metadata?.assetKey;
    if (!assetKey) {
      return;
    }
    swapBlockAsset(mesh, assetKey, mesh.metadata.dirName);
  };

  const createChamferedBox = (name) => {
    const half = 0.5;
    const radius = 0.11;
    const inner = half - radius;
    const subdivisions = 5;
    const positions = [];
    const indices = [];

    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

    const roundedPoint = (x, y, z) => {
      const cx = clamp(x, -inner, inner);
      const cy = clamp(y, -inner, inner);
      const cz = clamp(z, -inner, inner);
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      const len = Math.hypot(dx, dy, dz);

      if (len === 0) {
        return [x, y, z];
      }

      return [
        cx + (dx / len) * radius,
        cy + (dy / len) * radius,
        cz + (dz / len) * radius
      ];
    };

    const pushVertex = (point) => {
      positions.push(point[0], point[1], point[2]);
      return positions.length / 3 - 1;
    };

    const addFace = (axis, sign) => {
      const start = positions.length / 3;

      for (let row = 0; row <= subdivisions; row += 1) {
        for (let col = 0; col <= subdivisions; col += 1) {
          const u = -half + (col / subdivisions) * 2 * half;
          const v = -half + (row / subdivisions) * 2 * half;
          let point;

          if (axis === "x") {
            point = roundedPoint(sign * half, v, u);
          } else if (axis === "y") {
            point = roundedPoint(u, sign * half, v);
          } else {
            point = roundedPoint(u, v, sign * half);
          }

          pushVertex(point);
        }
      }

      const rowSize = subdivisions + 1;
      for (let row = 0; row < subdivisions; row += 1) {
        for (let col = 0; col < subdivisions; col += 1) {
          const a = start + row * rowSize + col;
          const b = a + 1;
          const c = a + rowSize;
          const d = c + 1;

          if (sign > 0) {
            indices.push(a, c, b, b, c, d);
          } else {
            indices.push(a, b, c, b, d, c);
          }
        }
      }
    };

    addFace("x", 1);
    addFace("x", -1);
    addFace("y", 1);
    addFace("y", -1);
    addFace("z", 1);
    addFace("z", -1);

    const mesh = new BABYLON.Mesh(name, scene);
    const vertexData = new BABYLON.VertexData();
    vertexData.positions = positions;
    vertexData.indices = indices;
    vertexData.normals = [];
    BABYLON.VertexData.ComputeNormals(positions, indices, vertexData.normals);
    vertexData.applyToMesh(mesh);
    return mesh;
  };

  const sameCell = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;

  const scanMovePath = (mesh) => {
    const meta = mesh.metadata;
    const dir = dirs[meta.dirName];
    let x = meta.x + dir.x;
    let y = meta.y + dir.y;
    let z = meta.z + dir.z;
    let lastFreeCell = { x: meta.x, y: meta.y, z: meta.z };

    for (let i = 0; i < 24; i += 1) {
      const hit = occupancy.get(cellKey(x, y, z));
      if (hit && !hit.metadata.leaving) {
        return {
          isClear: false,
          blocker: hit,
          targetCell: lastFreeCell
        };
      }
      lastFreeCell = { x, y, z };
      x += dir.x;
      y += dir.y;
      z += dir.z;
    }

    return {
      isClear: true,
      blocker: null,
      targetCell: lastFreeCell
    };
  };

  const pulseBlocked = (mesh) => {
    const original = mesh.position.clone();
    const dir = dirs[mesh.metadata.dirName];
    const offset = new BABYLON.Vector3(dir.x, dir.y, dir.z);
    const wiggle = new BABYLON.Animation("blocked-wiggle", "position", 60, BABYLON.Animation.ANIMATIONTYPE_VECTOR3, BABYLON.Animation.ANIMATIONLOOPMODE_CONSTANT);

    wiggle.setKeys([
      { frame: 0, value: original },
      { frame: 5, value: original.add(offset.scale(0.12)) },
      { frame: 10, value: original },
      { frame: 15, value: original.add(offset.scale(0.08)) },
      { frame: 22, value: original }
    ]);

    mesh.animations = [wiggle];
    scene.beginAnimation(mesh, 0, 22, false);
  };

  const bumpBlocker = (mesh, dirName) => {
    if (!mesh || mesh.isDisposed()) {
      return;
    }

    playSfx("blockage");

    const original = mesh.position.clone();
    const dir = dirs[dirName];
    const offset = new BABYLON.Vector3(dir.x, dir.y, dir.z).scale(0.16);
    const bump = new BABYLON.Animation("impact-bump", "position", 60, BABYLON.Animation.ANIMATIONTYPE_VECTOR3, BABYLON.Animation.ANIMATIONLOOPMODE_CONSTANT);

    bump.setKeys([
      { frame: 0, value: original },
      { frame: 5, value: original.add(offset) },
      { frame: 12, value: original.add(offset.scale(0.35)) },
      { frame: 20, value: original }
    ]);

    mesh.animations = [bump];
    scene.beginAnimation(mesh, 0, 20, false);
  };

  const flyAway = (mesh) => {
    const meta = mesh.metadata;
    const dir = dirs[meta.dirName];
    playSfx("fly");
    swapBlockAsset(mesh, "leaf", meta.dirName);
    meta.leaving = true;
    occupancy.delete(cellKey(meta.x, meta.y, meta.z));

    const start = mesh.position.clone();
    const end = start.add(new BABYLON.Vector3(dir.x, dir.y, dir.z).scale(26));
    const move = new BABYLON.Animation("fly-away", "position", 60, BABYLON.Animation.ANIMATIONTYPE_VECTOR3, BABYLON.Animation.ANIMATIONLOOPMODE_CONSTANT);

    move.setKeys([
      { frame: 0, value: start },
      { frame: 90, value: end }
    ]);

    mesh.animations = [move];
    let finished = false;
    const finishMove = () => {
      if (finished) {
        return;
      }
      finished = true;
      blocks = blocks.filter((block) => block !== mesh);
      if (!mesh.isDisposed()) {
        mesh.dispose();
      }
      busy = false;
      updateRemaining();
    };

    const animatable = scene.beginAnimation(mesh, 0, 90, false, 1, finishMove);
    animatable.onAnimationEndObservable.addOnce(finishMove);
    window.setTimeout(finishMove, 1700);
  };

  const slideToBlockedPosition = (mesh, targetCell, blocker) => {
    const meta = mesh.metadata;
    swapBlockAsset(mesh, "yellow", meta.dirName);
    const start = mesh.position.clone();
    const end = new BABYLON.Vector3(targetCell.x, targetCell.y, targetCell.z);
    const distance = BABYLON.Vector3.Distance(start, end);
    const frames = Math.max(16, Math.min(42, Math.round(distance * 8)));
    const move = new BABYLON.Animation("slide-to-blocker", "position", 60, BABYLON.Animation.ANIMATIONTYPE_VECTOR3, BABYLON.Animation.ANIMATIONLOOPMODE_CONSTANT);

    occupancy.delete(cellKey(meta.x, meta.y, meta.z));
    move.setKeys([
      { frame: 0, value: start },
      { frame: frames, value: end }
    ]);

    mesh.animations = [move];
    let finished = false;
    const finishMove = () => {
      if (finished) {
        return;
      }
      finished = true;
      meta.x = targetCell.x;
      meta.y = targetCell.y;
      meta.z = targetCell.z;
      occupancy.set(cellKey(meta.x, meta.y, meta.z), mesh);
      swapBlockAsset(blocker, "roof", blocker.metadata?.dirName);
      bumpBlocker(blocker, meta.dirName);
      callbacks.onMessage("Blocked. The cube stopped at the cube in its lane.");
      window.setTimeout(() => {
        restoreBlockAsset(mesh);
        restoreBlockAsset(blocker);
        busy = false;
        updateRemaining();
      }, 500);
    };

    const animatable = scene.beginAnimation(mesh, 0, frames, false, 1, finishMove);
    animatable.onAnimationEndObservable.addOnce(finishMove);
    window.setTimeout(finishMove, Math.max(350, frames * 18));
  };

  const tryRemove = (mesh) => {
    if (busy || !mesh.metadata || mesh.metadata.leaving) {
      return;
    }

    playSfx("tap");

    const path = scanMovePath(mesh);
    if (!path.isClear) {
      if (sameCell(path.targetCell, mesh.metadata)) {
        busy = true;
        callbacks.onMessage("Blocked. The next cube is directly in the way.");
        swapBlockAsset(mesh, "yellow", mesh.metadata.dirName);
        swapBlockAsset(path.blocker, "roof", path.blocker.metadata?.dirName);
        pulseBlocked(mesh);
        bumpBlocker(path.blocker, mesh.metadata.dirName);
        window.setTimeout(() => {
          restoreBlockAsset(mesh);
          restoreBlockAsset(path.blocker);
          busy = false;
          updateRemaining();
        }, 850);
        return;
      }

      busy = true;
      callbacks.onMessage("Blocked ahead. The cube moves until it reaches the stack.");
      slideToBlockedPosition(mesh, path.targetCell, path.blocker);
      return;
    }

    busy = true;
    callbacks.onMessage("Clear path. Block removed.");
    flyAway(mesh);
  };

  const addBlock = (x, y, z, color, dirName, faceName = "front", removable = true) => {
    const blockName = `block-${blocks.length}`;
    const assetKey = blockAssetByColor[color];
    const mesh = createAssetNode(assetKey, blockName, {
      fitToCell: true,
      orientToDir: dirName,
      assetKey
    }) || createChamferedBox(blockName);
    mesh.position.set(x, y, z);
    if (mesh instanceof BABYLON.Mesh) {
      mesh.material = makeMat(`mat-${blocks.length}`, color);
      mesh.enableEdgesRendering();
      mesh.edgesWidth = 1.0;
      mesh.edgesColor = new BABYLON.Color4(0.1, 0.12, 0.12, 0.28);
    }
    mesh.metadata = { x, y, z, dirName, removable, leaving: false, assetKey };

    if (removable) {
      bindBlockPickActions(mesh);
      blocks.push(mesh);
      occupancy.set(cellKey(x, y, z), mesh);
    }

    return mesh;
  };

  const addGroundBlock = (x, y, z, color) => {
    const mesh = BABYLON.MeshBuilder.CreateBox(`ground-${x}-${y}-${z}`, { size: 1 }, scene);
    mesh.position.set(x, y, z);
    mesh.material = makeMat(`ground-mat-${color}-${x}-${z}`, color);
    mesh.enableEdgesRendering();
    mesh.edgesWidth = 1.4;
    mesh.edgesColor = new BABYLON.Color4(0.14, 0.18, 0.12, 0.28);
    mesh.isPickable = false;
    return mesh;
  };

  const dirFromPosition = (x, y, z, fallback) => {
    const choices = [];
    if (x < -1) choices.push("left");
    if (x > 1) choices.push("right");
    if (y > 5) choices.push("up");
    if (y <= 4) choices.push("down");
    return choices[Math.abs(x * 19 + y * 13 + z * 7) % choices.length] || fallback;
  };

  const faceFromPosition = (x, z, fallback = "front") => {
    if (z < -1) return "front";
    if (z > 1) return "back";
    if (x < -1) return "left";
    if (x > 1) return "right";
    return fallback;
  };

  const buildIsland = () => {
    const islandAsset = createAssetNode("island", "island-asset", { fixIslandMaterials: true });
    if (islandAsset) {
      islandAsset.position.set(0, 0, 0);
      islandAsset.getChildMeshes().forEach((mesh) => {
        mesh.isPickable = false;
      });

      const water = BABYLON.MeshBuilder.CreateCylinder("water", { diameter: 24, height: 0.45, tessellation: 96 }, scene);
      const waterMat = makeMat("water-mat", "#05b9d7", 0.3);
      water.position.y = -1.72;
      waterMat.alpha = 1;
      water.material = waterMat;
      water.isPickable = false;
      return;
    }

    const radiusX = 8;
    const radiusZ = 5;

    for (let x = -radiusX; x <= radiusX; x += 1) {
      for (let z = -radiusZ; z <= radiusZ; z += 1) {
        const norm = (x * x) / (radiusX * radiusX) + (z * z) / (radiusZ * radiusZ);
        if (norm <= 1.08) {
          addGroundBlock(x, -1.15, z, palette.sand);
          if (norm <= 0.86) {
            addGroundBlock(x, -0.15, z, palette.dirt);
            addGroundBlock(x, 0.85, z, (x + z) % 3 === 0 ? palette.darkGrass : palette.grass);
          }
        }
      }
    }

    const water = BABYLON.MeshBuilder.CreateCylinder("water", { diameter: 24, height: 0.45, tessellation: 96 }, scene);
    const waterMat = makeMat("water-mat", "#05b9d7", 0.3);
    water.position.y = -1.72;
    waterMat.alpha = 1;
    water.material = waterMat;
    water.isPickable = false;
  };

  const buildHouse = () => {
    const placed = new Set();
    const addHouseBlock = (x, y, z, color, fallback = "up", face = faceFromPosition(x, z, "front")) => {
      const id = cellKey(x, y, z);
      if (placed.has(id)) {
        return;
      }
      placed.add(id);
      addBlock(x, y, z, color, dirFromPosition(x, y, z, fallback), face);
    };

    for (let x = -2; x <= 2; x += 1) {
      for (let y = 2; y <= 6; y += 1) {
        for (let z = -2; z <= 2; z += 1) {
          const isSurface = Math.abs(x) === 2 || Math.abs(z) === 2 || y === 6;
          const isDoorOpening = z === -2 && x >= -1 && x <= 1 && y >= 2 && y <= 4;
          if (isSurface && !isDoorOpening) {
            const color = y === 6 ? palette.trim : palette.wall;
            addHouseBlock(x, y, z, color);
          }
        }
      }
    }

    for (let x = -1; x <= 1; x += 1) {
      for (let y = 2; y <= 4; y += 1) {
        addHouseBlock(x, y, -2, x === 0 && y === 4 ? palette.yellow : palette.wood, y >= 3 ? "up" : "left", "front");
      }
    }

    [-1, 0, 1].forEach((x) => addHouseBlock(x, 5, -2, palette.wall, "up", "front"));
    addHouseBlock(-2, 4, -2, palette.wall, "up", "front");
    addHouseBlock(2, 4, -2, palette.wall, "up", "front");
    addHouseBlock(-2, 4, -1, palette.yellow, "left", "left");
    addHouseBlock(2, 4, 1, palette.yellow, "right", "right");
    addHouseBlock(0, 4, 2, palette.yellow, "up", "back");

    const roofLayers = [
      { y: 7, xSpan: 3 },
      { y: 8, xSpan: 2 },
      { y: 9, xSpan: 1 },
      { y: 10, xSpan: 0 }
    ];

    roofLayers.forEach(({ y, xSpan }) => {
      for (let x = -xSpan; x <= xSpan; x += 1) {
        for (let z = -3; z <= 3; z += 1) {
          addBlock(x, y, z, palette.roof, dirFromPosition(x, y, z, "up"), faceFromPosition(x, z, "front"));
        }
      }
    });
  };

  const buildPalm = () => {
    const fruitBlocks = [
      [1, 12, -3], [2, 13, -5], [8, 12, 1], [9, 13, -2]
    ];
    const fruitCells = new Set(fruitBlocks.map(([x, y, z]) => cellKey(x, y, z)));
    const trunk = [
      [5, 2, 0], [5, 3, 0], [5, 4, 0], [5, 5, 0],
      [5, 6, 0], [5, 7, 0], [5, 8, -1], [5, 9, -1],
      [5, 10, -1], [5, 11, -2], [5, 12, -2],
      [4, 5, 0], [5, 5, 1], [5, 8, 0], [6, 7, -1]
    ];

    trunk.forEach(([x, y, z], i) => addBlock(x, y, z, palette.wood, i % 3 === 0 ? "up" : i % 3 === 1 ? "right" : "left", faceFromPosition(x, z, "front")));

    [
      [5, 13, -2],
      [4, 13, -2], [3, 13, -2], [2, 13, -2], [1, 13, -2],
      [6, 13, -2], [7, 13, -2], [8, 13, -2], [9, 13, -2],
      [5, 13, -3], [5, 13, -4], [5, 13, -5], [5, 13, -6],
      [5, 13, -1], [5, 13, 0], [5, 13, 1], [5, 13, 2],
      [4, 14, -3], [3, 14, -4], [2, 14, -5],
      [6, 14, -3], [7, 14, -4], [8, 14, -5],
      [4, 14, -1], [3, 14, 0], [2, 14, 1],
      [6, 14, -1], [7, 14, 0], [8, 14, 1],
      [4, 15, -2], [5, 15, -2], [6, 15, -2],
      [5, 15, -3], [5, 15, -1],
      [3, 12, -3], [2, 12, -4], [7, 12, -1], [8, 12, 0],
      [1, 12, -2], [9, 12, -2]
    ]
      .filter(([x, y, z]) => !fruitCells.has(cellKey(x, y, z)))
      .forEach(([x, y, z]) => addBlock(x, y, z, palette.leaf, dirFromPosition(x - 5, y, z + 2, "up"), faceFromPosition(x - 5, z + 2, "front")));

    fruitBlocks.forEach(([x, y, z]) => addBlock(x, y, z, palette.yellow, dirFromPosition(x - 5, y, z + 2, "up"), faceFromPosition(x - 5, z + 2, "front")));
  };

  const buildBoat = () => {
    const hullMat = makeMat("boat-wood", "#a96023");

    for (let i = -2; i <= 2; i += 1) {
      const plank = BABYLON.MeshBuilder.CreateBox(`boat-plank-${i}`, { width: 0.9, height: 0.28, depth: 2.1 - Math.abs(i) * 0.25 }, scene);
      plank.position.set(-8.9 + i * 0.72, -0.82, 4.9);
      plank.rotation.z = i * 0.08;
      plank.material = hullMat;
      plank.isPickable = false;
    }

    const oar = BABYLON.MeshBuilder.CreateCylinder("oar", { diameter: 0.08, height: 3.2, tessellation: 12 }, scene);
    oar.position.set(-7.7, -0.35, 4.3);
    oar.rotation.z = Math.PI / 2.6;
    oar.rotation.x = Math.PI / 2;
    oar.material = hullMat;
    oar.isPickable = false;
  };


  const smoothStep = (value) => value * value * (3 - 2 * value);
  const lerp = (start, end, amount) => start + (end - start) * amount;
  const lerpVector = (start, end, amount) => new BABYLON.Vector3(
    lerp(start.x, end.x, amount),
    lerp(start.y, end.y, amount),
    lerp(start.z, end.z, amount)
  );

  const playIntroCameraAnimation = (camera, buildId) => {
    const intro = {
      startAlpha: -Math.PI / 3.25,
      orbitAlpha: -Math.PI / 1.55,
      finalAlpha: -Math.PI / 1.72,
      startBeta: Math.PI / 2.35,
      finalBeta: Math.PI / 2.55,
      startRadius: 62,
      finalRadius: 23,
      startTarget: new BABYLON.Vector3(0, 7.8, 0),
      finalTarget: new BABYLON.Vector3(0.85, 6.25, -0.75),
      orbitDuration: 1300,
      zoomDuration: 1500
    };

    camera.detachControl(canvas);
    camera.alpha = intro.startAlpha;
    camera.beta = intro.startBeta;
    camera.radius = intro.startRadius;
    camera.target.copyFrom(intro.startTarget);

    const startedAt = performance.now();
    const observer = scene.onBeforeRenderObservable.add(() => {
      if (buildId !== sceneBuildId || camera.isDisposed()) {
        scene.onBeforeRenderObservable.remove(observer);
        return;
      }

      const elapsed = performance.now() - startedAt;
      if (elapsed < intro.orbitDuration) {
        const amount = smoothStep(elapsed / intro.orbitDuration);
        camera.alpha = lerp(intro.startAlpha, intro.orbitAlpha, amount);
        camera.beta = intro.startBeta;
        camera.radius = intro.startRadius;
        camera.target.copyFrom(intro.startTarget);
        return;
      }

      const zoomElapsed = Math.min(elapsed - intro.orbitDuration, intro.zoomDuration);
      const amount = smoothStep(zoomElapsed / intro.zoomDuration);
      camera.alpha = lerp(intro.orbitAlpha, intro.finalAlpha, amount);
      camera.beta = lerp(intro.startBeta, intro.finalBeta, amount);
      camera.radius = lerp(intro.startRadius, intro.finalRadius, amount);
      camera.target.copyFrom(lerpVector(intro.startTarget, intro.finalTarget, amount));

      if (zoomElapsed >= intro.zoomDuration) {
        scene.onBeforeRenderObservable.remove(observer);
        camera.lowerBetaLimit = intro.finalBeta;
        camera.upperBetaLimit = intro.finalBeta;
        camera.attachControl(canvas, true);
      }
    });
  };
  const buildScene = async () => {
    const currentBuildId = ++sceneBuildId;
    const buildSceneRef = new BABYLON.Scene(engine);
    scene = buildSceneRef;
    scene.clearColor = BABYLON.Color4.FromHexString("#9ba8c4ff");
    blocks = [];
    occupancy = new Map();
    busy = false;
    setupSounds();

    const camera = new BABYLON.ArcRotateCamera("camera", -Math.PI / 3.25, Math.PI / 2.35, 62, new BABYLON.Vector3(0, 7.8, 0), scene);
    camera.lowerRadiusLimit = 10;
    camera.upperRadiusLimit = 70;
    camera.lowerBetaLimit = null;
    camera.upperBetaLimit = null;
    camera.wheelDeltaPercentage = 0.02;
    camera.panningSensibility = 0;

    const sun = new BABYLON.DirectionalLight("sun", new BABYLON.Vector3(-0.4, -1, -0.6), scene);
    sun.position.set(8, 16, 10);
    sun.intensity = 1.6;

    const hemi = new BABYLON.HemisphericLight("hemi", new BABYLON.Vector3(0, 1, 0), scene);
    hemi.intensity = 0.72;
    hemi.groundColor = BABYLON.Color3.FromHexString("#2f6f7c");

    try {
      await loadAssetContainers();
    } catch (error) {
      console.warn("Failed to load GLB assets, using generated fallback blocks.", error);
      assetContainers = {};
    }

    if (currentBuildId !== sceneBuildId) {
      buildSceneRef.dispose();
      return;
    }

    buildIsland();
    buildHouse();
    buildPalm();
    buildBoat();
    playIntroCameraAnimation(camera, currentBuildId);
    updateRemaining();
    callbacks.onMessage(callbacks.initialMessage);
  };

  const resize = () => {
    updateRenderResolution();
    engine.resize();
  };
  buildScene();
  engine.runRenderLoop(() => {
    if (scene) {
      scene.render();
    }
  });
  window.addEventListener("resize", resize);
  window.addEventListener("pointerdown", startBgMusic, { passive: true });

  return {
    reset() {
      if (scene) {
        scene.dispose();
      }
      buildScene();
    },
    dispose() {
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", startBgMusic);
      stopSounds();
      sceneBuildId += 1;
      if (scene) {
        scene.dispose();
      }
      engine.dispose();
    }
  };
}
