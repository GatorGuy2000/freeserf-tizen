// SPDX-License-Identifier: GPL-3.0-or-later

const pointerAction = { tap: 0, secondary: 1, doubleTap: 2, panStart: 3, pan: 4 };
const dragThreshold = 8; // CSS pixels, independent of backing resolution.
const longPressTime = 500;
const doubleTapTime = 350;
const pinchStep = Math.log(1.2);

function installTouchControls(canvas, sendPointer, zoom) {
    const contacts = new Map();
    let gesture;
    let lastTap;

    function position(event) {
        const rect = canvas.getBoundingClientRect();
        return {
            clientX: event.clientX,
            clientY: event.clientY,
            x: Math.max(0, Math.min(0.999999, (event.clientX - rect.left) / rect.width)),
            y: Math.max(0, Math.min(0.999999, (event.clientY - rect.top) / rect.height))
        };
    }

    function distance(a, b) {
        return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }

    function emit(action, point, dx = 0, dy = 0) {
        sendPointer(action, point.x, point.y, dx, dy);
    }

    function update(event, point) {
        contacts.set(event.pointerId, point);
        if (gesture.kind === 'pinch') {
            const [first, second] = contacts.values();
            const span = distance(first, second);
            if (span < 12) return;
            const steps = Math.trunc(Math.log(span / gesture.span) / pinchStep);
            if (steps) {
                zoom(steps, (first.x + second.x) / 2, (first.y + second.y) / 2);
                gesture.span *= Math.exp(steps * pinchStep);
            }
        } else if (gesture.kind === 'tap' || gesture.kind === 'pan') {
            if (gesture.kind === 'tap') {
                if (distance(point, gesture.origin) < dragThreshold) return;
                gesture.kind = 'pan';
                gesture.previous = point; // Consume the dead zone to avoid a jump.
                lastTap = undefined;
                emit(pointerAction.panStart, gesture.origin);
            } else {
                const dx = point.x - gesture.previous.x;
                const dy = point.y - gesture.previous.y;
                if (dx || dy) emit(pointerAction.pan, gesture.origin, dx, dy);
                gesture.previous = point;
            }
        }
    }

    canvas.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch') return;
        event.preventDefault();
        const point = position(event);
        contacts.set(event.pointerId, point);
        canvas.setPointerCapture(event.pointerId);
        if (contacts.size === 1) {
            gesture = { kind: 'tap', origin: point, started: event.timeStamp };
        } else {
            lastTap = undefined;
            gesture = contacts.size === 2 && gesture.kind !== 'blocked'
                ? { kind: 'pinch', span: Math.max(12, distance(...contacts.values())) }
                : { kind: 'blocked' };
        }
    });

    canvas.addEventListener('pointermove', event => {
        if (contacts.has(event.pointerId)) update(event, position(event));
    });

    canvas.addEventListener('pointerup', event => {
        if (!contacts.has(event.pointerId)) return;
        const point = position(event);
        update(event, point);
        if (gesture.kind === 'tap') {
            if (event.timeStamp - gesture.started >= longPressTime) {
                emit(pointerAction.secondary, point);
                lastTap = undefined;
            } else {
                emit(pointerAction.tap, point);
                if (lastTap && event.timeStamp - lastTap.time <= doubleTapTime &&
                    distance(point, lastTap.point) < dragThreshold) {
                    emit(pointerAction.doubleTap, point);
                    lastTap = undefined;
                } else {
                    lastTap = { time: event.timeStamp, point };
                }
            }
        }
        contacts.delete(event.pointerId);
        gesture = contacts.size ? { kind: 'blocked' } : undefined;
    });

    function cancel(event) {
        if (!contacts.delete(event.pointerId)) return;
        lastTap = undefined;
        gesture = contacts.size ? { kind: 'blocked' } : undefined;
    }

    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('lostpointercapture', cancel);
    // Safari can also synthesize mouse events from a TouchEvent sequence.
    // Keep these listeners on the canvas so the rest of the page can scroll.
    for (const type of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'gesturechange']) {
        canvas.addEventListener(type, event => event.preventDefault(), { passive: false });
    }
    canvas.addEventListener('contextmenu', event => event.preventDefault());

    return function reset() {
        contacts.clear();
        gesture = undefined;
        lastTap = undefined;
    };
}

function gameRenderSize(width, height) {
    const aspect = Math.max(1 / 3, Math.min(4, width / height));
    const frameWidth = Math.min(1200, 1200 * aspect, Math.max(400, width, 300 * aspect));
    return [Math.round(frameWidth), Math.round(frameWidth / aspect)];
}

function enableGameControls(instance, canvas, openSaveManager) {
    const main = document.querySelector('main');
    const stage = document.getElementById('gameContainer');
    const controls = document.getElementById('gameControls');
    const fullscreen = document.getElementById('fullscreenButton');
    const status = document.getElementById('gameStatus');
    const menuScale = document.getElementById('menuScale');
    const scaleKey = 'freeserf.menu-scale';
    try {
        const savedScale = localStorage.getItem(scaleKey);
        if (Array.from(menuScale.options).some(option => option.value === savedScale)) {
            menuScale.value = savedScale;
        }
    } catch { /* Storage can be disabled in the browser. */ }
    instance._freeserf_web_menu_scale(Number(menuScale.value));
    menuScale.addEventListener('change', () => {
        instance._freeserf_web_menu_scale(Number(menuScale.value));
        try {
            localStorage.setItem(scaleKey, menuScale.value);
        } catch { showStatus('The menu scale could not be remembered.'); }
    });
    const commands = {
        pause: ['p'], slower: ['-'], faster: ['+'],
        menu: ['n', 1], sound: ['s'], builds: ['b']
    };
    const zoomSteps = { zoomIn: 1, zoomOut: -1, zoomReset: 0 };
    const coarsePointer = matchMedia('(pointer: coarse)');
    const fitsViewport = () => coarsePointer.matches ||
        document.body.classList.contains('standalone');
    let statusTimer;
    let resizeTimer;

    function command(key, modifier = 0) {
        return instance._freeserf_web_command(key.charCodeAt(0), modifier);
    }

    function showStatus(message) {
        clearTimeout(statusTimer);
        status.textContent = message;
        status.hidden = false;
        statusTimer = setTimeout(() => { status.hidden = true; }, 4000);
    }

    const resetTouch = installTouchControls(
        canvas, instance._freeserf_web_pointer, instance._freeserf_web_zoom);
    canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
    // A key released while focus is in an HTML control will not reach SDL.
    canvas.addEventListener('blur', instance._freeserf_web_reset_keyboard);

    function fitCanvas() {
        if (!canvas.width || !canvas.height) return;
        const width = Math.min(stage.clientWidth,
            stage.clientHeight * canvas.width / canvas.height);
        main.style.setProperty('--fit-width', width + 'px');
        resetTouch();
    }

    function resizeStage() {
        fitCanvas();
        clearTimeout(resizeTimer);
        if (fitsViewport() && stage.clientWidth && stage.clientHeight) {
            const [width, height] = gameRenderSize(stage.clientWidth, stage.clientHeight);
            // Let Safari finish animating its toolbar or rotating before
            // reallocating SDL textures. Continue fitting the old canvas meanwhile.
            resizeTimer = setTimeout(() => instance._freeserf_web_resize(width, height), 100);
        }
    }

    function updateVisualViewport() {
        if (window.visualViewport?.height) {
            main.style.setProperty('--viewport-height', window.visualViewport.height + 'px');
        }
        resetTouch();
    }

    new ResizeObserver(resizeStage).observe(stage);
    new MutationObserver(fitCanvas).observe(canvas, {
        attributes: true, attributeFilter: ['width', 'height']
    });
    window.visualViewport?.addEventListener('resize', updateVisualViewport);
    coarsePointer.addEventListener('change', resizeStage);
    window.addEventListener('blur', resetTouch);
    document.addEventListener('visibilitychange', () => {
        resetTouch();
        if (!document.hidden) {
            updateVisualViewport();
            resizeStage();
        }
    });

    function syncFullscreenButton() {
        const expanded = document.fullscreenElement === main ||
            main.classList.contains('expanded');
        fullscreen.setAttribute('aria-pressed', expanded);
        fullscreen.textContent = expanded ? 'Exit' : 'Expand';
        fullscreen.setAttribute('aria-label', expanded ? 'Exit expanded view' : 'Expand game view');
        resetTouch();
    }

    async function toggleFullscreen() {
        if (document.fullscreenElement === main) {
            await document.exitFullscreen();
        } else if (main.classList.contains('expanded')) {
            main.classList.remove('expanded');
        } else {
            try {
                await main.requestFullscreen();
            } catch {
                if (fitsViewport()) {
                    showStatus('Game fills the available window.');
                } else {
                    main.classList.add('expanded');
                }
            }
        }
        syncFullscreenButton();
    }

    if (!main.requestFullscreen && fitsViewport()) {
        fullscreen.hidden = true;
    }
    document.addEventListener('fullscreenchange', syncFullscreenButton);
    window.addEventListener('keydown', event => {
        if (document.getElementById('saveManager').open) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) openSaveManager();
        } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey &&
            event.key.toLowerCase() === 'f' && !event.repeat) {
            event.preventDefault();
            event.stopImmediatePropagation();
            toggleFullscreen().catch(console.error);
        } else if (event.key === 'Escape' && main.classList.contains('expanded')) {
            main.classList.remove('expanded');
            syncFullscreenButton();
            event.stopImmediatePropagation();
        }
    }, true);

    controls.addEventListener('click', async event => {
        const button = event.target.closest('button');
        if (!button) return;
        const action = button.dataset.command;
        if (action === 'save') {
            openSaveManager();
            return;
        }
        if (event.detail > 0) canvas.focus({ preventScroll: true });
        try {
            if (button === fullscreen) {
                await toggleFullscreen();
                return;
            }
            if (Object.hasOwn(zoomSteps, action)) {
                instance._freeserf_web_zoom(zoomSteps[action], 0.5, 0.5);
                return;
            }
            const result = command(...commands[action]);
            if (action === 'pause' && result >= 0) {
                button.textContent = result ? 'Resume' : 'Pause';
                button.setAttribute('aria-label', result ? 'Resume game' : 'Pause game');
            } else if (action === 'sound' && result >= 0) {
                button.textContent = result ? 'Sound on' : 'Sound off';
                button.setAttribute('aria-pressed', Boolean(result));
            }
        } catch (error) {
            console.error(error);
            showStatus('The game could not complete that action.');
        }
    });

    document.body.classList.add('playing');
    controls.hidden = false;
    updateVisualViewport();
    resizeStage();
    return showStatus;
}
