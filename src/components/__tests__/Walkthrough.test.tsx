import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WalkthroughView } from '../Walkthrough';
import { resolveWalkthroughSteps, type WalkthroughStep } from '../../lib/walkthrough';
import { buttonByText, cleanup, click, press, render } from '../ui/__tests__/testUtils';

const STEPS: WalkthroughStep[] = [
  { id: 'a', title: 'First', body: 'Body one' },
  { id: 'b', title: 'Second', body: 'Body two', target: 'thing' },
  { id: 'c', title: 'Third', body: 'Body three', target: 'does-not-exist' },
];

interface HarnessProps {
  steps?: WalkthroughStep[];
  onClose: () => void;
  onExplore?: () => void;
}

function Harness({ steps = STEPS, onClose, onExplore }: HarnessProps) {
  const [index, setIndex] = useState(0);
  return (
    <WalkthroughView
      steps={steps}
      index={index}
      onNext={() => setIndex((i) => Math.min(i + 1, steps.length - 1))}
      onBack={() => setIndex((i) => Math.max(i - 1, 0))}
      onClose={onClose}
      onExplore={onExplore}
    />
  );
}

/** An on-screen `data-tour` anchor (jsdom lays nothing out, so its rectangle is faked). */
function anchorAt(name: string, left: number, top: number, width: number, height: number): HTMLElement {
  const anchor = document.createElement('div');
  anchor.setAttribute('data-tour', name);
  anchor.getBoundingClientRect = () =>
    ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(anchor);
  return anchor;
}

const blockers = () => Array.from(document.body.querySelectorAll<HTMLElement>('[data-walkthrough-blocker]'));

const card = () => document.body.querySelector('[role="dialog"]') as HTMLElement;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('WalkthroughView', () => {
  it('renders the first step as a labelled modal dialog', () => {
    render(<Harness onClose={() => {}} />);
    const dialog = card();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const label = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(label?.textContent).toBe('First');
    expect(dialog.textContent).toContain('Step 1 of 3');
    expect(dialog.textContent).toContain('Body one');
    expect(dialog.getAttribute('data-placement')).toBe('center');
    // First step: no Back.
    expect(Array.from(dialog.querySelectorAll('button')).some((b) => b.textContent === 'Back')).toBe(false);
  });

  it('Next and Back move between steps and focus the primary button', () => {
    render(<Harness onClose={() => {}} />);
    click(buttonByText('Next'));
    expect(card().textContent).toContain('Second');
    expect(card().textContent).toContain('Step 2 of 3');
    expect(document.activeElement).toBe(buttonByText('Next'));
    click(buttonByText('Back'));
    expect(card().textContent).toContain('First');
  });

  it('shows Finish on the last step and closes with it', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    click(buttonByText('Next'));
    click(buttonByText('Next'));
    expect(() => buttonByText('Next')).toThrow();
    click(buttonByText('Finish'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Skip tour closes', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    click(buttonByText('Skip tour'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape closes; arrow keys step through the tour', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    press(buttonByText('Next'), 'ArrowRight');
    expect(card().textContent).toContain('Second');
    press(buttonByText('Next'), 'ArrowLeft');
    expect(card().textContent).toContain('First');
    press(buttonByText('Next'), 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not hijack arrow keys typed into a text field elsewhere on the page', () => {
    render(<Harness onClose={() => {}} />);
    const input = document.createElement('input');
    document.body.appendChild(input);
    press(input, 'ArrowRight');
    expect(card().textContent).toContain('First');
    input.remove();
  });

  it('still renders, centred and without a spotlight, when the target is missing', () => {
    render(<Harness onClose={() => {}} />);
    click(buttonByText('Next')); // "thing" is not in the DOM
    click(buttonByText('Next')); // neither is "does-not-exist"
    expect(card().textContent).toContain('Third');
    expect(card().getAttribute('data-placement')).toBe('center');
    expect(document.body.querySelector('[data-walkthrough-spotlight]')).toBeNull();
  });

  it('spotlights a target that is on screen', () => {
    const anchor = anchorAt('thing', 100, 100, 120, 30);
    render(<Harness onClose={() => {}} />);
    click(buttonByText('Next'));
    expect(document.body.querySelector('[data-walkthrough-spotlight]')).not.toBeNull();
    expect(card().getAttribute('data-placement')).not.toBe('center');
    // The page underneath stays out of reach.
    expect(blockers()).toHaveLength(1);
    anchor.remove();
  });

  it('lets clicks through the spotlight of an interactive step, and nowhere else', () => {
    const anchor = anchorAt('stage', 200, 100, 400, 300);
    render(<Harness steps={[{ id: 'a', title: 'Play', body: 'Press it', target: 'stage', interactive: true }]} onClose={() => {}} />);
    const covers = (x: number, y: number) =>
      blockers().some((el) => {
        const [top, left, width, height] = [el.style.top, el.style.left, el.style.width, el.style.height].map(parseFloat);
        return x >= left && x < left + width && y >= top && y < top + height;
      });
    expect(covers(400, 250)).toBe(false);
    for (const [x, y] of [[50, 250], [800, 250], [400, 20], [400, 600]]) expect(covers(x, y)).toBe(true);
    expect(card().getAttribute('aria-modal')).toBe('false');
    anchor.remove();
  });

  it('offers the feature guide on the last card only', () => {
    const onExplore = vi.fn();
    render(<Harness onClose={() => {}} onExplore={onExplore} />);
    expect(() => buttonByText('See everything it can do')).toThrow();
    click(buttonByText('Next'));
    click(buttonByText('Next'));
    click(buttonByText('See everything it can do'));
    expect(onExplore).toHaveBeenCalledTimes(1);
  });

  it('restores focus to the previously focused element when it closes', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const view = render(<Harness onClose={() => {}} />);
    expect(document.activeElement).not.toBe(opener);
    view.unmount();
    expect(document.activeElement).toBe(opener);
  });

  it('walks the real step list end to end', () => {
    const steps = resolveWalkthroughSteps({ plan: null, report: null, hasMetadata: true, isTourSample: true });
    render(<Harness steps={steps} onClose={() => {}} />);
    for (let i = 0; i < steps.length - 1; i += 1) click(buttonByText('Next'));
    expect(card().textContent).toContain(`Step ${steps.length} of ${steps.length}`);
    expect(buttonByText('Finish')).toBeTruthy();
  });
});
