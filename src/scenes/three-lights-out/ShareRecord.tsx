import { Button } from '@ui-sdk/react/button';
import { DialogClose, DialogTitle } from '@ui-sdk/react/dialog';
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import { Copy, Download, Share2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Scorecard } from './records';
import { createShareFile, recordLabel, supportsImages } from './share-card';

const action =
  'inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 px-2 text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50';
const primary = action + ' cursor-pointer bg-[#ffda91] text-[#30191a] hover:bg-[#ffe3ad]';
const secondary = action + ' cursor-pointer bg-white/5 text-[#fff4e7] hover:bg-white/10';
const option =
  'h-10 min-w-0 flex-1 cursor-pointer rounded-[9px] text-[13px] font-medium text-[#ccc3ca] transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-white data-checked:bg-white/10 data-checked:text-[#ffda91]';
type ImageResult =
  | { key: string; file: File; url: string; shareable: boolean }
  | { key: string; failed: true };

function useCardPhoto(best: number, moment: boolean, hits?: number) {
  const [attempt, retry] = useState(0);
  const key = [best, moment, hits, attempt].join('-');
  const [result, setResult] = useState<ImageResult>();
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    // Prepare the file before the click so the native share sheet retains user activation.
    void createShareFile(best, moment, hits)
      .then((file) => {
        if (!active) return;
        url = URL.createObjectURL(file);
        setResult({ key, file, url, shareable: supportsImages(file, navigator) });
      })
      .catch(() => {
        if (active) setResult({ key, failed: true });
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [best, hits, key, moment]);
  return { result: result?.key === key ? result : undefined, retry: () => retry((n) => n + 1) };
}

export function ShareRecord({ bestCombo, totalHits }: Pick<Scorecard, 'bestCombo' | 'totalHits'>) {
  const [moment, setMoment] = useState(false);
  const [include, setInclude] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const hits = include ? totalHits : undefined;
  const label = recordLabel(bestCombo, hits);
  const { result, retry } = useCardPhoto(bestCombo, moment, hits);
  const image = result && 'file' in result ? result : null;
  const failed = result && 'failed' in result;

  async function share() {
    if (!image || lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice('');
    try {
      await navigator.share({ files: [image.file] });
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError'))
        setNotice('Save the image to share it from your device.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(label + ' — Vitrine');
      setNotice('Score copied.');
    } catch {
      setNotice(label);
    }
  }
  return (
    <>
      <DialogClose
        aria-label="Close sharing"
        className="absolute top-2 right-2 z-10 flex size-10 cursor-pointer items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
      >
        <X aria-hidden className="size-5" />
      </DialogClose>
      <div className="mx-auto aspect-[4/5] w-[min(100%,42dvh,max(11rem,80dvh-16.5rem))] overflow-hidden rounded-2xl bg-black/25 ring-1 ring-white/10 min-[640px]:w-[min(38vw,calc(80dvh-3.5rem),23rem)]">
        {image ? (
          <img
            src={image.url}
            alt={label}
            width={1080}
            height={1350}
            className="size-full object-contain select-auto [-webkit-touch-callout:default]"
          />
        ) : (
          <output className="flex size-full flex-col items-center justify-center gap-3 px-4 text-center text-[13px] text-white/70">
            {failed ? (
              <>
                Couldn’t prepare the image.
                <Button
                  className="cursor-pointer rounded-xl bg-white/10 px-5 py-2 text-white hover:bg-white/15"
                  onClick={retry}
                >
                  Try again
                </Button>
              </>
            ) : (
              'Preparing image…'
            )}
          </output>
        )}
      </div>
      <div className="flex min-w-0 flex-col min-[640px]:w-[min(43vw,18.5rem)] min-[640px]:pt-5">
        <DialogTitle className="mb-4 text-xl font-semibold tracking-tight max-[639px]:absolute max-[639px]:top-4 max-[639px]:left-5 max-[639px]:text-base">
          Share your best
        </DialogTitle>
        <SegmentedControl<'bedside' | 'moment'>
          aria-label="Card artwork"
          value={moment ? 'moment' : 'bedside'}
          onValueChange={(v) => {
            setNotice('');
            setMoment(v === 'moment');
          }}
          className="flex rounded-xl border border-white/10 bg-black/25 p-1"
        >
          <SegmentedControlItem value="bedside" className={option}>
            Bedside
          </SegmentedControlItem>
          <SegmentedControlItem value="moment" className={option}>
            Combo moment
          </SegmentedControlItem>
        </SegmentedControl>
        <div className="my-1 flex items-center justify-between gap-3 text-[13px]">
          <span>
            Include total hits{' '}
            <span className="ml-1 text-white/60 tabular-nums">
              {totalHits.toLocaleString('en-US')}
            </span>
          </span>
          <Switch
            aria-label="Include total hits"
            checked={include}
            onCheckedChange={(checked) => {
              setNotice('');
              setInclude(checked);
            }}
            className="inline-flex size-11 shrink-0 cursor-pointer items-center rounded-xl focus-visible:outline-2 focus-visible:outline-white"
          >
            <span
              className={`flex h-6 w-11 items-center rounded-full transition-colors ${include ? 'bg-[#ffda91]' : 'bg-white/20'}`}
            >
              <SwitchThumb className="pointer-events-none block size-[18px] translate-x-[3px] rounded-full bg-[#efe9e8] transition-transform data-checked:translate-x-[23px] data-checked:bg-[#41211b]" />
            </span>
          </Switch>
        </div>
        <div className="flex gap-2">
          {image?.shareable && (
            <Button disabled={busy} onClick={share} className={primary}>
              <Share2 aria-hidden className="size-4" />
              Share image
            </Button>
          )}
          {image ? (
            <a
              href={image.url}
              download={image.file.name}
              className={image.shareable ? secondary : primary}
            >
              <Download aria-hidden className="size-4" />
              Save image
            </a>
          ) : (
            <Button className={primary} disabled>
              <Download aria-hidden className="size-4" />
              Save image
            </Button>
          )}
          {image && !image.shareable && (
            <Button onClick={copy} className={secondary}>
              <Copy aria-hidden className="size-4" />
              Copy text
            </Button>
          )}
        </div>
        <output className="mt-3 min-h-4 text-center text-[11px] text-[#c7bac7] select-text">
          {notice || '1080 × 1350 PNG'}
        </output>
      </div>
    </>
  );
}
