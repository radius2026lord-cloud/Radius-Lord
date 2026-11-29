export type ProfileRates = {
  burstDownload: number;
  burstUpload: number;
  thresholdDownload: number;
  thresholdUpload: number;
  secondsDownload: number;
  secondsUpload: number;
};
export type ProfileQueue = {
  burst?: ProfileRates;
  priority?: number;
  minimumDownload?: number;
  minimumUpload?: number;
};

export function readProfileQueue(value: unknown): ProfileQueue | null {
  return value && typeof value === 'object' ? value as ProfileQueue :
    typeof value === 'string' ? JSON.parse(value) as ProfileQueue | null : null;
}

function rate(value: number | string | bigint) {
  const bps = BigInt(value);
  if (bps === 0n) return '0';
  if (bps % 1000000n === 0n) return bps / 1000000n + 'M';
  if (bps % 1000n === 0n) return bps / 1000n + 'k';
  return String(bps);
}

export function profileRateLimit(download: number | string | bigint, upload: number | string | bigint, queue?: ProfileQueue | null, factor = 1) {
  const base = rate(upload) + '/' + rate(download);
  if (!queue?.burst && !queue?.priority && queue?.minimumDownload == null) return base;
  const {burst} = queue;
  const pair = (down: number, up: number) => rate(up * factor) + '/' + rate(down * factor);
  const fields = [
    base,
    burst ? pair(burst.burstDownload, burst.burstUpload) : '0/0',
    burst ? pair(burst.thresholdDownload, burst.thresholdUpload) : '0/0',
    burst ? burst.secondsUpload + '/' + burst.secondsDownload : '1/1',
    String(queue.priority ?? 8),
  ];
  if (queue.minimumDownload != null && queue.minimumUpload != null) {
    fields.push(pair(queue.minimumDownload, queue.minimumUpload));
  }
  return fields.join(' ');
}
