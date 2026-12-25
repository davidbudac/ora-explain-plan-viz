import { useState } from 'react';
import { useFeatureGuide } from '../../hooks/useFeatureGuide';
import { usePlan } from '../../hooks/usePlanContext';
import { GUIDE_GROUPS, GUIDE_TOPICS } from '../../lib/featureGuide';
import type { GuideTopic, GuideTopicId } from '../../lib/featureGuide';
import { BTN_SECONDARY, Dialog, DialogBody, FOCUS_RING } from '../ui';
import { GuideGlyph } from './GuideGlyph';

/**
 * "What it can do": every guide topic, grouped by what the user is trying to
 * achieve. With a plan open each topic opens on that plan when it has the data;
 * otherwise it says what is missing and offers the sample.
 */
export function FeatureGuideDialog() {
  const { featureGuideOpen, setFeatureGuideOpen, startWalkthrough } = usePlan();
  const { context, goTo, openSample } = useFeatureGuide();
  const [loading, setLoading] = useState<GuideTopicId | null>(null);
  const hasPlan = context.plan !== null;
  const close = () => setFeatureGuideOpen(false);

  const showSample = async (topic: GuideTopic) => {
    setLoading(topic.id);
    try {
      if (await openSample(topic)) close();
    } finally {
      setLoading(null);
    }
  };

  return (
    <Dialog
      open={featureGuideOpen}
      onClose={close}
      title="What it can do"
      description={
        hasPlan
          ? 'Pick a question and see the answer in your plan. Opening a sample replaces the plan you have open.'
          : 'Pick a question. Each one opens a sample plan at the part of the app that answers it.'
      }
      size="xl"
    >
      <DialogBody className="space-y-7 pb-6">
        {GUIDE_GROUPS.map((group) => (
          <section key={group.id} aria-labelledby={`guide-group-${group.id}`}>
            <h3 id={`guide-group-${group.id}`} className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {group.title}
            </h3>
            <ul className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
              {GUIDE_TOPICS.filter((topic) => topic.group === group.id).map((topic) => {
                const destination = hasPlan ? topic.onPlan(context) : null;
                return (
                  <li key={topic.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-5">
                    <GuideGlyph topic={topic.id} className="hidden shrink-0 sm:block" />
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-medium text-slate-900 dark:text-slate-100">{topic.question}</h4>
                      <p className="mt-1 max-w-prose text-[13px] leading-5 text-slate-600 dark:text-slate-300">{topic.answer}</p>
                      {hasPlan && !destination && topic.needs && (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{topic.needs}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:w-52 sm:justify-end">
                      <button
                        type="button"
                        title={topic.sampleNote}
                        aria-label={`Open the sample for: ${topic.question}`}
                        disabled={loading !== null}
                        onClick={() => void showSample(topic)}
                        className={
                          destination
                            ? `rounded-md px-2 py-1.5 text-[13px] font-medium text-slate-600 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-slate-100 ${FOCUS_RING}`
                            : BTN_SECONDARY
                        }
                      >
                        {destination ? 'Sample' : 'Open sample'}
                      </button>
                      {destination && (
                        <button
                          type="button"
                          aria-label={`Show in my plan: ${topic.question}`}
                          onClick={() => {
                            close();
                            goTo(destination);
                          }}
                          className={BTN_SECONDARY}
                        >
                          Show in my plan
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <p className="text-[13px] text-slate-600 dark:text-slate-300">
          Prefer to be shown around?{' '}
          <button
            type="button"
            onClick={() => {
              close();
              void startWalkthrough();
            }}
            className={`rounded font-medium text-blue-600 hover:underline dark:text-blue-400 ${FOCUS_RING}`}
          >
            Take the two-minute tour
          </button>
        </p>
      </DialogBody>
    </Dialog>
  );
}
