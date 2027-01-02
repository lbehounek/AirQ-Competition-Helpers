/**
 * What is different between the disciplines apart from distances. Code asks here for the
 * property it is about ("one sheet?") and not for a name: `=== 'precision'` with everything
 * else taken for a rally gave a third discipline the rules of a rally without a word.
 */
import type { Discipline, LabelingMode } from './index';

export interface DisciplineTraits {
  /** What track photos are labelled with. */
  readonly labels: LabelingMode;
  /** The rules know only these labels, so the user is not offered the others. */
  readonly labelsFixed: boolean;
  /** Track photos on one printed sheet, or on two split at a turning point. */
  readonly sheets: 1 | 2;
  /** Whether there is an answer sheet with distances from the point before. */
  readonly answerSheet: boolean;
  /** Photos lie on both sides of the track; otherwise only on the left one. */
  readonly bothSides: boolean;
  /** Whether the user may let photos start 1 NM after SP. */
  readonly nearStartOption: boolean;
}

const TRAITS: Readonly<Record<Discipline, DisciplineTraits>> = {
  precision: { labels: 'numbers', labelsFixed: true, sheets: 1, answerSheet: false, bothSides: false, nearStartOption: false },
  rally: { labels: 'letters', labelsFixed: false, sheets: 2, answerSheet: true, bothSides: true, nearStartOption: true },
  // LAA art. 2.8.7(g)(1): the crew writes the number of the photo. Art. 2.8.7(f)(6): up to 18
  // objects, more than one sheet holds, so there are two. The rules say nothing about sheets.
  ul: { labels: 'numbers', labelsFixed: true, sheets: 2, answerSheet: true, bothSides: true, nearStartOption: false },
};

export const traitsOf = (discipline: Discipline): DisciplineTraits => TRAITS[discipline];
