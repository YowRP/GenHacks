/** Pass a fresh array to collect the stations for a schematic map without changing the estimate. */
export function typicalMrtJourney(origin: string, destination: string, stops?: string[]): {
  normalMinutes: number;
  lineSummary: string;
} | null;
