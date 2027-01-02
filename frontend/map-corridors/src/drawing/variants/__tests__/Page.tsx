import { useEffect } from 'react'
import { DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { EMPTY_DRAWING } from '@airq/shared-route-network'
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage'
import { useCourseVariants, type CourseVariantsStore } from '../../../hooks/useCourseVariants'
import { smallNetwork } from '../../__tests__/support/smallNetwork'
import DrawingScreen from '../../DrawingScreen'
import type { DrawingModeProps } from '../../types'

const NEVER = async () => {}
const NETWORK = smallNetwork()

/** The drawing with the real hook of the variants, as the app puts them together. Tells `onStore` what the hook gives. */
export function Page({ storage, dir, onStore, ...props }: { storage: SafeReadStorage; dir: DirectoryHandle; onStore: (store: CourseVariantsStore) => void } & Partial<DrawingModeProps>) {
  const store = useCourseVariants({ storage, competitionDir: dir, closeIfDeleted: NEVER })
  // After the effects of the screen in it: told earlier, a key pressed at once would still meet the one that is loading.
  useEffect(() => { onStore(store) })
  return <DrawingScreen initial={EMPTY_DRAWING} photos={[]} discipline="rally" ulClass="B" corridorConfig={DISCIPLINE_CONFIGS.rally} readData={NETWORK.read} onDraft={() => {}} onApply={() => {}} onClose={() => {}} variants={store} {...props} />
}
