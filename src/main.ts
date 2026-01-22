import * as BABYLON from 'babylonjs';
import 'babylonjs-loaders';

// --- CONFIGURATION ---
const MODELS_PATH = '/models/';

// --- INITIALIZATION ---
const container = document.getElementById('canvas-container');
if (!container) throw new Error("Missing #canvas-container");

const canvas = document.createElement('canvas');
canvas.style.width = '100%';
canvas.style.height = '100%';
canvas.style.touchAction = 'none'; 
canvas.oncontextmenu = function (e) { e.preventDefault(); return false; };
container.appendChild(canvas);

const engine = new BABYLON.Engine(canvas, true);
const scene = new BABYLON.Scene(engine);
scene.clearColor = new BABYLON.Color4(0.94, 0.94, 0.94, 1);

// --- CAMERA ---
const camera = new BABYLON.ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 2.5, 10, BABYLON.Vector3.Zero(), scene);
camera.attachControl(canvas, true);
camera.wheelPrecision = 3; 
camera.minZ = 0.1;
camera.panningMouseButton = 2; 
camera.panningSensibility = 50;

// --- LIGHTING ---
const hemiLight = new BABYLON.HemisphericLight("hemiLight", new BABYLON.Vector3(0, 1, 0), scene);
hemiLight.intensity = 0.7;
const dirLight = new BABYLON.DirectionalLight("dirLight", new BABYLON.Vector3(-1, -2, -1), scene);
dirLight.position = new BABYLON.Vector3(5, 10, 5);
dirLight.intensity = 0.8;
const shadowGenerator = new BABYLON.ShadowGenerator(1024, dirLight);
shadowGenerator.useBlurExponentialShadowMap = true;

// --- GIZMO MANAGER ---
const gizmoManager = new BABYLON.GizmoManager(scene);
gizmoManager.positionGizmoEnabled = true;
gizmoManager.usePointerToAttachGizmos = false;
gizmoManager.clearGizmoOnEmptyPointerEvent = true;

// --- STATE ---
let allLoadedMeshes: BABYLON.AbstractMesh[] = [];
let selectedMesh: BABYLON.AbstractMesh | null = null;

// --- INSPECTOR UI REFERENCES ---
const inputs = {
    px: document.getElementById('p-x') as HTMLInputElement,
    py: document.getElementById('p-y') as HTMLInputElement,
    pz: document.getElementById('p-z') as HTMLInputElement,
    rx: document.getElementById('r-x') as HTMLInputElement,
    ry: document.getElementById('r-y') as HTMLInputElement,
    rz: document.getElementById('r-z') as HTMLInputElement,
    sx: document.getElementById('s-x') as HTMLInputElement,
    sy: document.getElementById('s-y') as HTMLInputElement,
    sz: document.getElementById('s-z') as HTMLInputElement,
};

// --- DELETE BUTTON LOGIC (NEW) ---
document.getElementById('btn-delete-object')!.onclick = () => {
    if (selectedMesh) {
        // 1. Remove from Scene
        selectedMesh.dispose(); 
        
        // 2. Remove from our tracking array
        allLoadedMeshes = allLoadedMeshes.filter(m => m !== selectedMesh);
        
        // 3. Clear Selection & Gizmo
        gizmoManager.attachToMesh(null);
        selectedMesh = null;
        
        // 4. Clear Inspector UI
        Object.values(inputs).forEach(i => i.value = '');
    } else {
      //  alert("Please select an object to delete first.");
    }
};

// --- HELPER: UPDATE UI ---
function updateInspectorUI() {
    if (!selectedMesh || selectedMesh.isDisposed()) return;
    
    if (document.activeElement !== inputs.px) inputs.px.value = selectedMesh.position.x.toFixed(2);
    if (document.activeElement !== inputs.py) inputs.py.value = selectedMesh.position.y.toFixed(2);
    if (document.activeElement !== inputs.pz) inputs.pz.value = selectedMesh.position.z.toFixed(2);

    let euler: BABYLON.Vector3;
    if (selectedMesh.rotationQuaternion) {
        euler = selectedMesh.rotationQuaternion.toEulerAngles();
    } else {
        euler = selectedMesh.rotation;
    }
    const degX = (euler.x * 180 / Math.PI);
    const degY = (euler.y * 180 / Math.PI);
    const degZ = (euler.z * 180 / Math.PI);

    if (document.activeElement !== inputs.rx) inputs.rx.value = degX.toFixed(0);
    if (document.activeElement !== inputs.ry) inputs.ry.value = degY.toFixed(0);
    if (document.activeElement !== inputs.rz) inputs.rz.value = degZ.toFixed(0);

    if (document.activeElement !== inputs.sx) inputs.sx.value = selectedMesh.scaling.x.toFixed(2);
    if (document.activeElement !== inputs.sy) inputs.sy.value = selectedMesh.scaling.y.toFixed(2);
    if (document.activeElement !== inputs.sz) inputs.sz.value = selectedMesh.scaling.z.toFixed(2);
}

// --- HELPER: APPLY UI TO MESH ---
function applyInspectorToMesh() {
    if (!selectedMesh || selectedMesh.isDisposed()) return;

    const px = parseFloat(inputs.px.value) || 0;
    const py = parseFloat(inputs.py.value) || 0;
    const pz = parseFloat(inputs.pz.value) || 0;
    selectedMesh.position.set(px, py, pz);

    const rx = (parseFloat(inputs.rx.value) || 0) * (Math.PI / 180);
    const ry = (parseFloat(inputs.ry.value) || 0) * (Math.PI / 180);
    const rz = (parseFloat(inputs.rz.value) || 0) * (Math.PI / 180);
    
    if (selectedMesh.rotationQuaternion) {
        selectedMesh.rotationQuaternion = BABYLON.Quaternion.FromEulerAngles(rx, ry, rz);
    } else {
        selectedMesh.rotation.set(rx, ry, rz);
    }

    const sx = parseFloat(inputs.sx.value) || 1;
    const sy = parseFloat(inputs.sy.value) || 1;
    const sz = parseFloat(inputs.sz.value) || 1;
    selectedMesh.scaling.set(sx, sy, sz);
}

Object.values(inputs).forEach(input => input.addEventListener('input', applyInspectorToMesh));

// --- LOAD HELPER ---
async function loadModel(filename: string, options: { snap: boolean, movable: boolean }) {
    try {
        const result = await BABYLON.SceneLoader.ImportMeshAsync("", MODELS_PATH, filename, scene);
        const root = result.meshes[0]; 
        root.name = filename; 

        root.rotationQuaternion = BABYLON.Quaternion.Identity();
        root.scaling = new BABYLON.Vector3(1, 1, 1);             

        root.metadata = { filename, isFurniture: true, isMovable: options.movable };

        result.meshes.forEach(m => {
            if (m !== root) {
                if (options.movable) shadowGenerator.addShadowCaster(m);
                m.receiveShadows = true;
                m.metadata = { parentRoot: root, isChild: true };
                m.isPickable = true;
            }
        });

        const tagChildren = (mesh: BABYLON.AbstractMesh) => {
             mesh.getChildren().forEach(child => {
                 if (child instanceof BABYLON.AbstractMesh) {
                     child.metadata = { parentRoot: root, isChild: true };
                     child.isPickable = true;
                     tagChildren(child);
                 }
             });
        };
        tagChildren(root);

        if (options.snap) {
            root.computeWorldMatrix(true);
            let minY = Number.MAX_VALUE;
            root.getChildMeshes(false).forEach(m => {
                const bottom = m.getBoundingInfo().boundingBox.minimumWorld.y;
                if (bottom < minY) minY = bottom;
            });
            if (minY !== Number.MAX_VALUE && Math.abs(minY) > 0.01) root.position.y -= minY;
            else root.position.y = 0;
        }

        allLoadedMeshes.push(root);
        return root;
    } catch (error) {
        console.error(`Error loading ${filename}:`, error);
        return null;
    }
}

// --- INITIAL LOAD ---
loadModel('room_shell.glb', { snap: false, movable: false });

// --- SPAWN LOGIC ---
(window as any).spawnFurniture = async (filename: string) => {
    const mesh = await loadModel(filename, { snap: true, movable: true });
    if (mesh) {
        gizmoManager.attachToMesh(mesh);
        selectedMesh = mesh;
    }
};

(window as any).setMode = (mode: 'translate' | 'rotate' | 'scale') => {
    gizmoManager.positionGizmoEnabled = (mode === 'translate');
    gizmoManager.rotationGizmoEnabled = (mode === 'rotate');
    gizmoManager.scaleGizmoEnabled = (mode === 'scale');
};

// --- SELECTION LOGIC ---
scene.onPointerObservable.add((pointerInfo) => {
    if (pointerInfo.type === BABYLON.PointerEventTypes.POINTERDOWN) {
        if (pointerInfo.event.button !== 0) return; 

        if (pointerInfo.pickInfo && pointerInfo.pickInfo.hit && pointerInfo.pickInfo.pickedMesh) {
            const clicked = pointerInfo.pickInfo.pickedMesh;
            let target = null;

            if (clicked.metadata?.isMovable) target = clicked;
            else if (clicked.metadata?.parentRoot?.metadata?.isMovable) target = clicked.metadata.parentRoot;

            if (target) {
                gizmoManager.attachToMesh(target);
                selectedMesh = target;
            } else {
                gizmoManager.attachToMesh(null);
                selectedMesh = null;
            }
        } else {
            gizmoManager.attachToMesh(null);
            selectedMesh = null;
        }
        
        if (!selectedMesh) Object.values(inputs).forEach(i => i.value = '');
    }
});

// --- LOAD SETUP ---
(window as any).loadSetup = async () => {
    gizmoManager.attachToMesh(null);
    selectedMesh = null;
    allLoadedMeshes.forEach(m => m.dispose());
    allLoadedMeshes = [];

    const parts = ['setup_part_base.glb', 'setup_part_decor.glb', 'setup_part_furniture.glb'];
    for (const part of parts) {
        await loadModel(part, { snap: false, movable: !part.includes('base') });
    }
  //  alert("Setup Loaded!");
};

// --- SAVE/RESTORE ---
const SAVE_KEY = 'babylonRoomConfig_v2'; 
document.getElementById('save-btn')!.onclick = () => {
    const data = allLoadedMeshes.map(m => {
        if (m.isDisposed()) return null; // Skip deleted items
        return {
            filename: m.metadata.filename,
            pos: m.position.asArray(),
            rot: m.rotationQuaternion ? m.rotationQuaternion.asArray() : m.rotation.asArray(),
            scl: m.scaling.asArray(),
            mov: m.metadata.isMovable,
            isQuat: !!m.rotationQuaternion
        };
    }).filter(d => d !== null);

    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  //  alert("Scene Saved!");
};

document.getElementById('restore-btn')!.onclick = async () => {
    const dataString = localStorage.getItem(SAVE_KEY);
    if (!dataString) return alert("No Save Found");

    gizmoManager.attachToMesh(null);
    selectedMesh = null;
    allLoadedMeshes.forEach(m => m.dispose());
    allLoadedMeshes = [];

    const data = JSON.parse(dataString);
    for (const d of data) {
        if (!d.filename) continue;
        const mesh = await loadModel(d.filename, { snap: false, movable: d.mov });
        if (mesh) {
            mesh.position = BABYLON.Vector3.FromArray(d.pos);
            mesh.scaling = BABYLON.Vector3.FromArray(d.scl);
            if (d.isQuat || d.rot.length === 4) mesh.rotationQuaternion = BABYLON.Quaternion.FromArray(d.rot);
            else { mesh.rotationQuaternion = null; mesh.rotation = BABYLON.Vector3.FromArray(d.rot); }
        }
    }
   // alert("Restored!");
};

document.getElementById('clear-btn')!.onclick = async () => {
    gizmoManager.attachToMesh(null);
    selectedMesh = null;
    allLoadedMeshes.forEach(m => m.dispose());
    allLoadedMeshes = [];
    await loadModel('room_shell.glb', { snap: false, movable: false });
};

// --- RENDER LOOP ---
engine.runRenderLoop(() => {
    scene.render();
    updateInspectorUI();
});

window.addEventListener('resize', () => engine.resize());