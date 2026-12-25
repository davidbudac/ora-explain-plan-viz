import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GUIDE_TOPICS } from '../../lib/featureGuide';
import { FeatureGuideDialog } from '../guide/FeatureGuideDialog';
import { StartScreen } from '../guide/StartScreen';
import { loadPlan, renderPlanContext } from '../ui/__tests__/planContext';
import { buttonByText, cleanup, click } from '../ui/__tests__/testUtils';

const button = (label: string) =>
  document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('FeatureGuideDialog', () => {
  it('offers the sample of every topic when no plan is open', () => {
    const handle = renderPlanContext(<FeatureGuideDialog />);
    act(() => handle.current().setFeatureGuideOpen(true));
    for (const topic of GUIDE_TOPICS) {
      expect(button(`Open the sample for: ${topic.question}`), topic.id).not.toBeNull();
      expect(button(`Show in my plan: ${topic.question}`), topic.id).toBeNull();
    }
  });

  it('goes to the feature in the open plan, and says what is missing otherwise', async () => {
    const handle = renderPlanContext(<FeatureGuideDialog />);
    await loadPlan(handle);
    act(() => handle.current().setFeatureGuideOpen(true));
    // Estimates only: no actual rows to compare with.
    expect(button('Show in my plan: Where did the optimizer guess wrong?')).toBeNull();
    expect(document.body.textContent).toContain('Needs actual rows');

    click(button('Show in my plan: Which step moves the most data?')!);
    expect(handle.current().viewMode).toBe('sankey');
    expect(handle.current().featureGuideOpen).toBe(false);
  });

  it('opens a sample at the feature and closes', async () => {
    const handle = renderPlanContext(<FeatureGuideDialog />);
    act(() => handle.current().setFeatureGuideOpen(true));
    click(button('Open the sample for: How did it actually run?')!);
    await settle();
    expect(handle.current().parsedPlan).not.toBeNull();
    expect(handle.current().viewMode).toBe('experimental');
    expect(handle.current().experimentalSubView).toBe('cinema');
    expect(handle.current().featureGuideOpen).toBe(false);
  });

  it('opens the two-plan sample on Compare', async () => {
    const handle = renderPlanContext(<FeatureGuideDialog />);
    act(() => handle.current().setFeatureGuideOpen(true));
    click(button('Open the sample for: What changed between two plans?')!);
    await settle();
    const parsed = handle.current().plans.filter((slot) => slot.parsedPlan);
    expect(parsed).toHaveLength(2);
    for (const slot of parsed) expect(slot.parsedPlan!.warnings ?? []).toEqual([]);
    expect(handle.current().viewMode).toBe('compare');
  });
});

describe('StartScreen', () => {
  it('opens a question on its sample, with the operation selected', async () => {
    const handle = renderPlanContext(<StartScreen />);
    const card = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.startsWith('Where did the optimizer guess wrong?'))!;
    click(card);
    await settle();
    expect(handle.current().viewMode).toBe('hierarchical');
    expect(handle.current().selectedNodeId).toBe(4);
  });

  it('starts the tour and opens the feature guide', async () => {
    const handle = renderPlanContext(<StartScreen />);
    click(buttonByText('See everything it can do'));
    expect(handle.current().featureGuideOpen).toBe(true);
    click(buttonByText('Take the two-minute tour'));
    await settle();
    expect(handle.current().walkthroughOpen).toBe(true);
    expect(handle.current().parsedPlan).not.toBeNull();
  });
});
