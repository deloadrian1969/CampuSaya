export function cleanDeduplicateCaseMessages(rawList: any[]): any[] {
  if (!Array.isArray(rawList)) return [];
  const sorted = [...rawList].sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
  const unique: any[] = [];

  for (const item of sorted) {
    if (!item) continue;
    const itemText = String(item.message || '').trim();
    const hasAttachments = Array.isArray(item.attachments) && item.attachments.length > 0;
    if (!itemText && !hasAttachments && !item.messageType) continue;

    const itemTime = new Date(item.timestamp || 0).getTime();
    const isDup = unique.some((existing) => {
      if (existing.id && item.id && existing.id === item.id) return true;
      const existingTime = new Date(existing.timestamp || 0).getTime();
      const sameSender = String(existing.sender || '').toLowerCase() === String(item.sender || '').toLowerCase();
      const sameText = String(existing.message || '').trim() === itemText;
      const sameType = (existing.messageType || '') === (item.messageType || '');
      const closeTime = Math.abs(existingTime - itemTime) < 30000;
      return sameSender && sameText && sameType && closeTime;
    });

    if (!isDup) {
      unique.push(item);
    }
  }

  return unique;
}
