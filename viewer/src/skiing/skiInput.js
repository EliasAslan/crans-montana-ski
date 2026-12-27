import { SKI_KEYBINDINGS } from "./skiConfig.js";

/**
 * Decoupled keyboard input controller for Skiing Mode.
 * - Uses physical key codes (e.code) mapped through SKI_KEYBINDINGS.
 * - Supports edge-triggered jump press AND release (hold-to-load / release-to-pop).
 * - Clears all held inputs cleanly on blur, tab hide, or mode disable.
 * - Supports optional programmatic override for automated testing.
 */

function isFormTarget(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function createSkiInput({
  bindings = SKI_KEYBINDINGS,
  onToggleDebug = null,
  onToggleMute = null,
  onCycleCamera = null,
  onUserGesture = null,
} = {}) {
  const heldCodes = new Set();
  const codeToAction = new Map();

  for (const [action, codes] of Object.entries(bindings)) {
    for (const code of codes) {
      codeToAction.set(code, action);
    }
  }

  let enabled = false;
  let jumpQueued = false;
  let jumpReleaseQueued = false;
  let jumpWasHeldByKey = false;
  let resetQueued = false;
  let switchQueued = false;
  let interactQueued = false;
  let override = null;

  function clear() {
    heldCodes.clear();
    jumpQueued = false;
    jumpReleaseQueued = false;
    jumpWasHeldByKey = false;
    resetQueued = false;
    switchQueued = false;
    interactQueued = false;
  }

  function isActionHeld(action) {
    if (override && typeof override[action] === "boolean") {
      return override[action];
    }
    const codes = bindings[action];
    if (!codes) return false;
    for (let i = 0; i < codes.length; i++) {
      if (heldCodes.has(codes[i])) return true;
    }
    return false;
  }

  function handleKeyDown(e) {
    if (!enabled) return;
    if (isFormTarget(e.target) || isFormTarget(document.activeElement)) return;

    onUserGesture?.();

    const action = codeToAction.get(e.code);
    if (!action) return;

    if (e.code === "Space" || e.code.startsWith("Arrow") || e.code === "F3") {
      e.preventDefault();
    }

    if (action === "toggleDebug") {
      if (!e.repeat && onToggleDebug) onToggleDebug();
      return;
    }

    if (action === "toggleMute") {
      if (!e.repeat && onToggleMute) onToggleMute();
      return;
    }

    if (action === "cycleCamera") {
      if (!e.repeat && onCycleCamera) onCycleCamera();
      return;
    }

    if (action === "jump") {
      if (!e.repeat) {
        jumpQueued = true;
        jumpWasHeldByKey = true;
      }
      heldCodes.add(e.code);
      return;
    }

    if (action === "reset") {
      if (!e.repeat) resetQueued = true;
      return;
    }

    if (action === "toggleSwitch") {
      if (!e.repeat) switchQueued = true;
      return;
    }

    if (action === "interact") {
      if (!e.repeat) interactQueued = true;
      return;
    }

    heldCodes.add(e.code);
  }

  function handleKeyUp(e) {
    const action = codeToAction.get(e.code);
    heldCodes.delete(e.code);
    if (action === "jump" && jumpWasHeldByKey) {
      jumpWasHeldByKey = false;
      if (enabled) jumpReleaseQueued = true;
    }
  }

  function handlePointerGesture() {
    if (enabled) onUserGesture?.();
  }

  function handleBlur() {
    clear();
  }

  function handleVisibilityChange() {
    if (document.hidden) clear();
  }

  function handleFocusIn(e) {
    if (isFormTarget(e.target)) clear();
  }

  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("pointerdown", handlePointerGesture, { passive: true });
  window.addEventListener("blur", handleBlur);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  document.addEventListener("focusin", handleFocusIn);

  const inputObj = {
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    steer: 0,
    jumpHeld: false,
    grabHeld: false,
    butterHeld: false,
    consumeJump() {
      const v = jumpQueued;
      jumpQueued = false;
      return v;
    },
    consumeJumpRelease() {
      const v = jumpReleaseQueued;
      jumpReleaseQueued = false;
      return v;
    },
    consumeReset() {
      const v = resetQueued;
      resetQueued = false;
      return v;
    },
    consumeSwitch() {
      const v = switchQueued;
      switchQueued = false;
      return v;
    },
    consumeInteract() {
      const v = interactQueued;
      interactQueued = false;
      return v;
    },
  };

  return {
    getInput() {
      const accelerate = isActionHeld("accelerate");
      const brake = isActionHeld("brake");
      const left = isActionHeld("left");
      const right = isActionHeld("right");
      const steer = (right ? 1 : 0) - (left ? 1 : 0);
      const jumpHeld = isActionHeld("jump");
      const grabHeld = isActionHeld("grab");
      const butterHeld = isActionHeld("butter");

      inputObj.accelerate = accelerate;
      inputObj.brake = brake;
      inputObj.left = left;
      inputObj.right = right;
      inputObj.steer = steer;
      inputObj.jumpHeld = jumpHeld;
      inputObj.grabHeld = grabHeld;
      inputObj.butterHeld = butterHeld;
      return inputObj;
    },
    setEnabled(val) {
      const next = Boolean(val);
      if (enabled === next) return;
      enabled = next;
      if (!enabled) clear();
    },
    isEnabled: () => enabled,
    setOverride(partial) {
      const prevJump = override?.jump === true;
      const prevSwitch = override?.toggleSwitch === true;
      const prevInteract = override?.interact === true;
      override = { ...(override || {}), ...partial };
      if (partial?.jump === true && !prevJump) jumpQueued = true;
      if (partial?.jump === false && prevJump) jumpReleaseQueued = true;
      if (partial?.toggleSwitch === true && !prevSwitch) switchQueued = true;
      if (partial?.interact === true && !prevInteract) interactQueued = true;
      if (partial?.reset === true) resetQueued = true;
    },
    clearOverride() {
      if (override?.jump === true) jumpReleaseQueued = true;
      override = null;
    },
    triggerJump() {
      jumpQueued = true;
    },
    triggerJumpRelease() {
      jumpReleaseQueued = true;
    },
    triggerReset() {
      resetQueued = true;
    },
    clear,
    dispose() {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("pointerdown", handlePointerGesture);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.removeEventListener("focusin", handleFocusIn);
    },
  };
}
