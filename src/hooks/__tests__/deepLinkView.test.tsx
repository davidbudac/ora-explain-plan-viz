import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup } from '../../components/ui/__tests__/testUtils';
import { renderPlanContext } from '../../components/ui/__tests__/planContext';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

async function start(search: string) {
  window.history.replaceState(null, '', `/${search}`);
  const ctx = renderPlanContext();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return ctx;
}

describe('?view= deep link', () => {
  it('opens Experimental on the named sub-view', async () => {
    const ctx = await start('?example=13&view=cinema');
    expect(ctx.current().parsedPlan).not.toBeNull();
    expect(ctx.current().viewMode).toBe('experimental');
    expect(ctx.current().experimentalSubView).toBe('cinema');
  });

  it('accepts any sub-view name, case-insensitively', async () => {
    const ctx = await start('?example=13&view=Waterfall');
    expect(ctx.current().viewMode).toBe('experimental');
    expect(ctx.current().experimentalSubView).toBe('waterfall');
  });

  it('opens Cinema by default for a new user', async () => {
    const ctx = await start('');
    expect(ctx.current().experimentalSubView).toBe('cinema');
  });

  it('opens the schema metadata tab by its plain name', async () => {
    const ctx = await start('?example=28&view=metadata');
    expect(ctx.current().viewMode).toBe('metadata');
  });
});

describe('?tour=1 deep link', () => {
  it('starts the tour on the plan in the link', async () => {
    const ctx = await start('?example=13&tour=1');
    expect(ctx.current().parsedPlan).not.toBeNull();
    expect(ctx.current().walkthroughOpen).toBe(true);
  });

  it('loads the tour sample when the link has no plan', async () => {
    const ctx = await start('?tour=1');
    expect(ctx.current().parsedPlan).not.toBeNull();
    expect(ctx.current().walkthroughOpen).toBe(true);
  });

  it('is off by default', async () => {
    const ctx = await start('?example=13');
    expect(ctx.current().walkthroughOpen).toBe(false);
  });
});
