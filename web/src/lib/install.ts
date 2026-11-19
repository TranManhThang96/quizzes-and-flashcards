/** The banner needs a live install event and no prior dismissal. */
export function showInstallBanner(dismissed: boolean, available: boolean): boolean {
  return available && !dismissed;
}
