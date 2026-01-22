import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls';

// --- CONFIGURATION ---
const MODELS_PATH = '/models/';

// --- INITIALIZATION ---
const container = document.getElementById('canvas-container');
if (!container) throw new Error("Missing #canvas-container");

// 1. Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf0f0f0); // Light Gray

// 2. Camera
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 10000);
camera.position.set(8, 8, 8);

// 3. Renderer
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
container.appendChild(renderer.domElement);

// --- CONTROLS (ORBIT) ---
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.05;
orbit.zoomSpeed = 1.5; // Fast Zoom

// FIX: Enable Right-Click Panning
// Left = Rotate, Right = Pan, Middle = Zoom
orbit.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN
};

// --- LIGHTING ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(5, 10, 5);
dirLight.castShadow = true;
scene.add(dirLight);

// --- LOADERS ---
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/v1/decoders/');
const loader = new GLTFLoader();
loader.setDRACOLoader(dracoLoader);

// --- TRANSFORM CONTROLS (GIZMO) ---
const transformControl = new TransformControls(camera, renderer.domElement);
// Fix: Gizmo on top
transformControl.addEventListener('dragging-changed', (event) => {
    orbit.enabled = !event.value; // Disable Orbit while dragging gizmo
});
scene.add(transformControl);

// --- STATE ---
let allLoadedObjects: THREE.Object3D[] = []; // Track all furniture
let selectedObject: THREE.Object3D | null = null;
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

// --- UI REFERENCES ---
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

// --- HELPER: SNAP TO FLOOR ---
function snapToFloor(object: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(object);
    const heightOffset = 0 - box.min.y;
    object.position.y += heightOffset;
}

// --- CORE: LOAD MODEL ---
// Wrapped in Promise for Async/Await (Sequential Loading)
function loadModel(filename: string, options: { snap: boolean, movable: boolean }): Promise<THREE.Object3D> {
    return new Promise((resolve, reject) => {
        loader.load(`${MODELS_PATH}${filename}`, (gltf) => {
            const model = gltf.scene;

            // 1. Force Reset Rotation/Scale (Like Babylon version)
            model.rotation.set(0, 0, 0);
            model.scale.set(1, 1, 1);

            // 2. Metadata Tags
            model.userData.isFurniture = true; // This marks it as a "Root"
            model.userData.isMovable = options.movable;
            model.userData.filename = filename;

            // 3. Process Children (Shadows)
            model.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                    child.castShadow = options.movable;
                    child.receiveShadow = true;
                }
            });

            // 4. Snap Logic
            if (options.snap) {
                // Initial snap to 0,0,0
                model.position.set(0, 0, 0);
                snapToFloor(model);
            }

            scene.add(model);
            allLoadedObjects.push(model);
            resolve(model);
        }, undefined, (error) => {
            console.error(`Error loading ${filename}:`, error);
            resolve(null as any); // Resolve null to keep chain going
        });
    });
}

// --- 1. INITIAL LOAD ---
loadModel('room_shell.glb', { snap: false, movable: false });

// --- 2. SPAWN FURNITURE ---
(window as any).spawnFurniture = async (filename: string) => {
    const model = await loadModel(filename, { snap: true, movable: true });
    if (model) {
        selectObject(model);
    }
};

// --- 3. MODES ---
(window as any).setMode = (mode: 'translate' | 'rotate' | 'scale') => {
    transformControl.setMode(mode);
};

// --- 4. SELECTION LOGIC ---
function selectObject(object: THREE.Object3D | null) {
    selectedObject = object;

    if (object) {
        transformControl.attach(object);
    } else {
        transformControl.detach();
        // Clear UI
        Object.values(inputs).forEach(i => i.value = '');
    }
}

// Listen for clicks
window.addEventListener('pointerdown', (event) => {
    // Ignore clicks on UI
    if ((event.target as HTMLElement).closest('#ui-controls') || 
        (event.target as HTMLElement).closest('#inspector') ||
        (event.target as HTMLElement).closest('#delete-container')) return;

    // Only Left Click (0) selects. Right click (2) pans.
    if (event.button !== 0) return;

    // Calculate Mouse Position
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(allLoadedObjects, true);

    if (intersects.length > 0) {
        let target = intersects[0].object;

        // Traverse UP to find the "Root" furniture object
        // (Solves "Clicking Pillow selects Bed" issue)
        while (target.parent && !target.userData.isFurniture) {
            target = target.parent;
        }

        // Check if we found a movable furniture root
        if (target.userData.isFurniture && target.userData.isMovable) {
            selectObject(target);
        } else {
            // Clicked Fixed Shell
            selectObject(null);
        }
    } else {
        // Clicked Void
        selectObject(null);
    }
});

// --- 5. INSPECTOR UI SYNC ---
function updateInspectorUI() {
    if (!selectedObject) return;

    // Position
    if (document.activeElement !== inputs.px) inputs.px.value = selectedObject.position.x.toFixed(2);
    if (document.activeElement !== inputs.py) inputs.py.value = selectedObject.position.y.toFixed(2);
    if (document.activeElement !== inputs.pz) inputs.pz.value = selectedObject.position.z.toFixed(2);

    // Rotation (Convert Radians to Degrees)
    const degX = THREE.MathUtils.radToDeg(selectedObject.rotation.x);
    const degY = THREE.MathUtils.radToDeg(selectedObject.rotation.y);
    const degZ = THREE.MathUtils.radToDeg(selectedObject.rotation.z);

    if (document.activeElement !== inputs.rx) inputs.rx.value = degX.toFixed(0);
    if (document.activeElement !== inputs.ry) inputs.ry.value = degY.toFixed(0);
    if (document.activeElement !== inputs.rz) inputs.rz.value = degZ.toFixed(0);

    // Scale
    if (document.activeElement !== inputs.sx) inputs.sx.value = selectedObject.scale.x.toFixed(2);
    if (document.activeElement !== inputs.sy) inputs.sy.value = selectedObject.scale.y.toFixed(2);
    if (document.activeElement !== inputs.sz) inputs.sz.value = selectedObject.scale.z.toFixed(2);
}

function applyInspectorToMesh() {
    if (!selectedObject) return;

    // Position
    const px = parseFloat(inputs.px.value) || 0;
    const py = parseFloat(inputs.py.value) || 0;
    const pz = parseFloat(inputs.pz.value) || 0;
    selectedObject.position.set(px, py, pz);

    // Rotation (Degrees -> Radians)
    const rx = THREE.MathUtils.degToRad(parseFloat(inputs.rx.value) || 0);
    const ry = THREE.MathUtils.degToRad(parseFloat(inputs.ry.value) || 0);
    const rz = THREE.MathUtils.degToRad(parseFloat(inputs.rz.value) || 0);
    selectedObject.rotation.set(rx, ry, rz);

    // Scale
    const sx = parseFloat(inputs.sx.value) || 1;
    const sy = parseFloat(inputs.sy.value) || 1;
    const sz = parseFloat(inputs.sz.value) || 1;
    selectedObject.scale.set(sx, sy, sz);
}

// Attach Listeners
Object.values(inputs).forEach(input => input.addEventListener('input', applyInspectorToMesh));

// --- 6. DELETE LOGIC ---
document.getElementById('btn-delete-object')!.onclick = () => {
    if (selectedObject) {
        // Remove from Scene
        scene.remove(selectedObject);
        // Remove from Array
        allLoadedObjects = allLoadedObjects.filter(obj => obj !== selectedObject);
        // Deselect
        selectObject(null);
    } else {
      //  alert("Select an object to delete.");
    }
};

// --- 7. SETUP LOADING (SEQUENTIAL) ---
(window as any).loadSetup = async () => {
    // Clear
    selectObject(null);
    allLoadedObjects.forEach(obj => scene.remove(obj));
    allLoadedObjects = [];

    // Note: We deliberately exclude room_shell here if you want "Complete Setup" to imply
    // loading the shell + items.
    // If you want to KEEP the shell, change the logic to filter it out instead of removing all.
    // For now, we mimic the Babylon logic: Clear All -> Load List.

    const parts = [
        'room_shell.glb', // Explicitly load shell first
        'setup_part_base.glb',
        'setup_part_decor.glb',
        'setup_part_furniture.glb'
    ];

    for (const part of parts) {
        const isShell = part === 'room_shell.glb' || part.includes('base');
        await loadModel(part, { snap: false, movable: !isShell });
    }
   // alert("Three.js Setup Loaded!");
};

// --- 8. SAVE / RESTORE ---
const SAVE_KEY = 'threejsRoomConfig';

document.getElementById('save-btn')!.onclick = () => {
    const data = allLoadedObjects.map(obj => ({
        filename: obj.userData.filename,
        pos: obj.position.toArray(),
        rot: obj.rotation.toArray().slice(0, 3), // Euler (x,y,z)
        scl: obj.scale.toArray(),
        mov: obj.userData.isMovable
    }));
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
   // alert("Scene Saved!");
};

document.getElementById('restore-btn')!.onclick = async () => {
    const dataString = localStorage.getItem(SAVE_KEY);
    if (!dataString) return alert("No Save Found");

    // Clear
    selectObject(null);
    allLoadedObjects.forEach(obj => scene.remove(obj));
    allLoadedObjects = [];

    const data = JSON.parse(dataString);
    for (const d of data) {
        if (!d.filename) continue;
        const model = await loadModel(d.filename, { snap: false, movable: d.mov });
        if (model) {
            model.position.fromArray(d.pos);
            model.rotation.fromArray(d.rot);
            model.scale.fromArray(d.scl);
        }
    }
   // alert("Restored!");
};

document.getElementById('clear-btn')!.onclick = async () => {
    selectObject(null);
    allLoadedObjects.forEach(obj => scene.remove(obj));
    allLoadedObjects = [];
    await loadModel('room_shell.glb', { snap: false, movable: false });
};

// --- RESIZE HANDLER ---
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- ANIMATION LOOP ---
function animate() {
    requestAnimationFrame(animate);
    
    // Orbit Damping
    orbit.update();

    // Sync UI every frame
    updateInspectorUI();

    renderer.render(scene, camera);
}
animate();