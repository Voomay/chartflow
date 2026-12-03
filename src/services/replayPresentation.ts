import type {Candle} from '../types/trading';

// Presentation only: ease between two already-revealed snapshots of the same bar.
// Never used by order fills, account metrics, the replay clock or saved history.
export function interpolateRevealedCandle(from:Candle,to:Candle,progress:number):Candle {
  const t=Math.max(0,Math.min(1,progress));
  if(t===1||from.time!==to.time)return {...to};
  // Continuous ease-out so consecutive ticks chain without a stop-start pause at t=0
  const ease=1-Math.pow(1-t,2);
  const mix=(a:number,b:number)=>a+(b-a)*ease;
  const close=mix(from.close,to.close),open=to.open;
  return {...to,open,close,high:Math.max(open,close,mix(from.high,to.high)),low:Math.min(open,close,mix(from.low,to.low)),volume:mix(from.volume,to.volume)};
}

// Smoothly animates a newly revealed bar along a natural OHLC path within its exact [low, high] bounds:
// open -> initial wick -> opposite wick -> final close. Presentation only.
export function animateNewCandlePath(target:Candle,progress:number):Candle {
  const t=Math.max(0,Math.min(1,progress));
  if(t>=1)return {...target};
  const bullish=target.close>=target.open;
  const firstExtreme=bullish?target.low:target.high;
  const secondExtreme=bullish?target.high:target.low;
  const smooth=(x:number)=>x*x*(3-2*x);
  let price:number;
  let high=target.open;
  let low=target.open;
  if(t<0.28){
    const p=smooth(t/0.28);
    price=target.open+(firstExtreme-target.open)*p;
    high=Math.max(target.open,price);
    low=Math.min(target.open,price);
  }else if(t<0.72){
    const p=smooth((t-0.28)/0.44);
    price=firstExtreme+(secondExtreme-firstExtreme)*p;
    high=Math.max(target.open,firstExtreme,price);
    low=Math.min(target.open,firstExtreme,price);
  }else{
    const p=smooth((t-0.72)/0.28);
    price=secondExtreme+(target.close-secondExtreme)*p;
    high=Math.max(target.open,firstExtreme,secondExtreme,price);
    low=Math.min(target.open,firstExtreme,secondExtreme,price);
  }
  return {
    ...target,
    open:target.open,
    close:price,
    high:Math.min(target.high,Math.max(high,target.open,price)),
    low:Math.max(target.low,Math.min(low,target.open,price)),
    volume:(target.volume||0)*smooth(t),
  };
}

export function revealedHistorySamplesMatch(previous:{length:number;firstClose:number;midClose:number},candles:Candle[]):boolean {
  const oldMiddle=Math.floor(previous.length/2);
  // Compare the old sample index, not a newly shifted midpoint after appending.
  // An active final candle is allowed to develop and is never a history sample.
  return (previous.length<2||previous.firstClose===candles[0]?.close)&&
    (oldMiddle>=previous.length-1||previous.midClose===candles[oldMiddle]?.close);
}
