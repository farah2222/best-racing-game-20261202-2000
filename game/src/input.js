// input.js — keyboard and mouse, the two ways a driver talks to the game.
//
// Arrow keys and WASD drive; Space brakes; P pauses; M mutes; R restarts;
// Enter confirms menus. Mouse clicks the on-screen buttons (Start, Resume,
// Restart, Mute). The state object is plain data so the game loop and the
// screenshots can read it without touching the DOM.

export function makeInput() {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    brake: false,
    // Edge-triggered actions, consumed by the game loop each frame.
    pressedEnter: false,
    pressedPause: false,
    pressedMute: false,
    pressedRestart: false,
    pressedAny: false,
    // Last mouse click in canvas pixels, consumed by the menu code.
    clickX: null,
    clickY: null,
    clickConsumed: true,
  };
}

const KEYMAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'brake',
};

export function attachInput(input, canvas) {
  window.addEventListener('keydown', (e) => {
    if (e.repeat) {
      if (KEYMAP[e.code] || e.code === 'Space') e.preventDefault();
      return;
    }
    const field = KEYMAP[e.code];
    if (field) {
      input[field] = true;
      e.preventDefault();
    }
    if (e.code === 'Enter') input.pressedEnter = true;
    if (e.code === 'KeyP' || e.code === 'Escape') input.pressedPause = true;
    if (e.code === 'KeyM') input.pressedMute = true;
    if (e.code === 'KeyR') input.pressedRestart = true;
    input.pressedAny = true;
  });
  window.addEventListener('keyup', (e) => {
    const field = KEYMAP[e.code];
    if (field) input[field] = false;
  });
  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    input.clickX = (e.clientX - rect.left) * scaleX;
    input.clickY = (e.clientY - rect.top) * scaleY;
    input.clickConsumed = false;
    input.pressedAny = true;
  });
  // Keep focus on the game so arrow keys never scroll the page.
  window.addEventListener('blur', () => {
    input.up = input.down = input.left = input.right = input.brake = false;
  });
}

// Steering and throttle the car reads each frame, -1..1.
export function driveInput(input) {
  const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let throttle = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  if (input.brake) throttle = -1;
  return { steer, throttle };
}

// Clear the edge-triggered flags after the game loop has read them.
export function consumeEdges(input) {
  input.pressedEnter = false;
  input.pressedPause = false;
  input.pressedMute = false;
  input.pressedRestart = false;
  input.pressedAny = false;
  input.clickConsumed = true;
  input.clickX = null;
  input.clickY = null;
}
