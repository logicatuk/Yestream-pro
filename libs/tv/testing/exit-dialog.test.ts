import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { h, render } from 'preact';
import { ExitDialog } from '../feature/src/exit-dialog';

test('ExitDialog renders Exit Yestream? with Cancel focused first, supports Cancel, Exit, and Back', () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
    const prevGlobals = {
        window: globalThis.window,
        document: globalThis.document,
        HTMLElement: globalThis.HTMLElement,
        Node: globalThis.Node,
        requestAnimationFrame: globalThis.requestAnimationFrame,
    };
    Object.assign(globalThis, {
        window: dom.window,
        document: dom.window.document,
        HTMLElement: dom.window.HTMLElement,
        Node: dom.window.Node,
        requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(cb, 0),
    });

    try {
        let canceled = 0;
        let exited = 0;
        const container = dom.window.document.getElementById('root')!;

        render(
            h(ExitDialog, {
                onCancel: () => {
                    canceled++;
                },
                onExit: () => {
                    exited++;
                },
            }),
            container
        );

        const dialog = dom.window.document.querySelector('[role="dialog"]');
        assert.ok(dialog, 'Exit dialog should render');
        assert.equal(dialog.getAttribute('aria-label'), 'Exit Yestream?');

        const buttons = Array.from(dialog.querySelectorAll('button')).map((b) =>
            b.textContent?.trim()
        );
        assert.ok(buttons.includes('Cancel'), 'Should have Cancel button');
        assert.ok(buttons.includes('Exit'), 'Should have Exit button');

        assert.equal(
            dom.window.document.activeElement?.textContent?.trim(),
            'Cancel',
            'Cancel should receive initial focus'
        );

        const cancelBtn = Array.from(dialog.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === 'Cancel'
        )!;
        const exitBtn = Array.from(dialog.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === 'Exit'
        )!;

        cancelBtn.click();
        assert.equal(canceled, 1);
        assert.equal(exited, 0);

        exitBtn.click();
        assert.equal(exited, 1);

        // Pressing Back inside dialog cancels and stops propagation
        let bubbled = false;
        dom.window.addEventListener('keydown', () => {
            bubbled = true;
        });
        dialog.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', {
                key: 'Escape',
                bubbles: true,
                cancelable: true,
            })
        );
        assert.equal(canceled, 2);
        assert.equal(bubbled, false, 'Back inside ExitDialog must stop propagation');

        render(null, container);
    } finally {
        Object.assign(globalThis, prevGlobals);
        dom.window.close();
    }
});
