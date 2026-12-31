import type { Airfield } from '@airq/shared-route-network'

/** What an airfield is called for a person: its name, and its code when it has one. */
export const airfieldLabel = ({ name, code }: Airfield) => (code ? `${name} (${code})` : name)
