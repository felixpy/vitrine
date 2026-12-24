import { Dialog, DialogBackdrop, DialogContent } from '@ui-sdk/react/dialog';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover';
import { Share2, Trophy } from 'lucide-react';
import { useRef, useState, useSyncExternalStore } from 'react';
import type { Records } from './records';
import { ShareRecord } from './ShareRecord';

const numbers = new Intl.NumberFormat('en-US');

export function PunchRecord({ records }: { records: Records }) {
  const card = useSyncExternalStore(records.subscribe, records.read);
  const trophy = useRef<HTMLButtonElement>(null);
  const [sharing, setSharing] = useState(false);
  return (
    <>
      <Popover>
        <PopoverTrigger
          ref={trophy}
          aria-label="Punch record"
          title="Punch record"
          className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#e5e9f2] transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white data-open:bg-white/15 md:order-last md:size-[42px] md:border md:border-white/[0.12] md:bg-[#0b0e14]/76 md:shadow-[0_8px_28px_rgba(0,0,0,0.28)] md:backdrop-blur-sm md:hover:bg-[#252630]/90 md:data-open:bg-[#252630]"
        >
          <Trophy
            aria-hidden
            className={card.bestCombo >= 2 ? 'size-4 text-[#ffce79]' : 'size-4'}
          />
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={10}
          collisionPadding={12}
          aria-label="Punch record"
          className="z-40 w-[min(17.5rem,calc(100vw-24px))] rounded-2xl border border-white/[0.14] bg-[#100f14]/90 px-4 pt-3.5 pb-3 text-[#e8ebf2] shadow-[0_16px_44px_rgba(0,0,0,0.42)] backdrop-blur-xl"
        >
          <h2 className="flex items-center gap-2 text-[13px] font-medium">
            <Trophy aria-hidden className="size-4 text-[#ffce79]" /> Punch record
          </h2>
          <dl className="my-3 grid grid-cols-2 gap-3 border-y border-white/10 py-3.5">
            {(
              [
                ['Total hits', card.totalHits],
                ['Best combo', card.bestCombo],
              ] as const
            ).map(([label, value], i) => (
              <div key={label}>
                <dt className="text-[11px] text-[#b9bbc7]">{label}</dt>
                <dd
                  className={`mt-0.5 font-semibold tabular-nums tracking-tight ${i ? 'text-[#ffda91]' : 'text-white'} ${value > 999999 ? 'text-base' : 'text-2xl'}`}
                >
                  {i === 1 && '×'}
                  {numbers.format(value)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-[11px] text-[#a8acb9]">
            {card.temporary ? 'This session only' : 'Saved in this browser'} · Manual hits only
          </p>
          <PopoverClose
            className="mt-3 flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#ffda91] text-[13px] font-semibold text-[#30191a] hover:bg-[#ffe3ad] focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-50"
            disabled={!card.bestCombo}
            onClick={() => setSharing(true)}
          >
            <Share2 aria-hidden className="size-4" />
            Share
          </PopoverClose>
          {!card.bestCombo && (
            <p className="mt-2 text-center text-[11px] text-[#c4bfcc]">
              Land a punch to share your record.
            </p>
          )}
        </PopoverContent>
      </Popover>
      <Dialog open={sharing} onOpenChange={setSharing}>
        <DialogBackdrop className="fixed inset-0 z-50 bg-[#08060c]/70 backdrop-blur-sm" />
        <DialogContent
          initialFocus="content"
          finalFocus={() => trophy.current}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') event.stopPropagation();
          }}
          className="fixed inset-0 z-50 m-auto flex h-fit max-h-[calc(100dvh-1.5rem)] w-[min(25rem,calc(100vw-1.5rem))] flex-col items-stretch gap-4 overflow-y-auto rounded-3xl border border-white/15 bg-[#19141b] px-4 pt-14 pb-4 text-[#fff8ed] shadow-2xl outline-none min-[640px]:w-fit min-[640px]:flex-row min-[640px]:items-center min-[640px]:gap-6 min-[640px]:p-5"
        >
          <ShareRecord bestCombo={card.bestCombo} totalHits={card.totalHits} />
        </DialogContent>
      </Dialog>
    </>
  );
}
