import { useCallback, useMemo } from 'react';
import { SAMPLE_PLANS_WITH_ORDER } from '../examples';
import type { SamplePlan } from '../examples';
import type { GuideDestination, GuidePlanContext, GuideTopic } from '../lib/featureGuide';
import { usePlan } from './usePlanContext';

/** The bundled example behind a guide topic. */
export function guideSample(topic: GuideTopic): SamplePlan | null {
  return SAMPLE_PLANS_WITH_ORDER.find((sample) => sample.order === Number(topic.example)) ?? null;
}

/** Opens guide topics, either on their bundled example or on the plan that is open now. */
export function useFeatureGuide() {
  const {
    plans, parsedPlan, advisorReport, metadataBundle, hottestNodeId, loadExample,
    setViewMode, setExperimentalSubView, setSankeyMetric, setHintLens, selectNode, setVisualizationMaximized,
    setBaselineDialogOpen, setReportDialogOpen, setHandoffDialogOpen,
  } = usePlan();

  const parsedPlanCount = plans.filter((slot) => slot.parsedPlan).length;
  const context = useMemo<GuidePlanContext>(
    () => ({ plan: parsedPlan, report: advisorReport, bundle: metadataBundle, hottestNodeId, parsedPlanCount }),
    [parsedPlan, advisorReport, metadataBundle, hottestNodeId, parsedPlanCount],
  );

  const goTo = useCallback(
    ({ view, subView, flow, hintLens, node, dialog }: GuideDestination) => {
      if (subView) setExperimentalSubView(subView);
      if (flow) setSankeyMetric(flow);
      if (hintLens) setHintLens(true);
      if (view) setViewMode(view);
      if (node !== undefined) selectNode(node);
      if (dialog === 'baseline') setBaselineDialogOpen(true);
      if (dialog === 'report') setReportDialogOpen(true);
      if (dialog === 'handoff') setHandoffDialogOpen(true);
    },
    [setExperimentalSubView, setSankeyMetric, setHintLens, setViewMode, selectNode, setBaselineDialogOpen, setReportDialogOpen, setHandoffDialogOpen],
  );

  /** Load the topic's example and go to the feature. Resolves false when the user kept their plan. */
  const openSample = useCallback(
    async (topic: GuideTopic): Promise<boolean> => {
      const sample = guideSample(topic);
      if (!sample || !(await loadExample(sample))) return false;
      setVisualizationMaximized(false);
      goTo(topic.destination);
      return true;
    },
    [loadExample, setVisualizationMaximized, goTo],
  );

  return { context, goTo, openSample };
}
