import React, { useState, useEffect } from 'react';
import { X, BookOpen, Award, CheckCircle2 } from 'lucide-react';
import { GameId } from '../../types';
import { soundManager } from '../../services/sound';

interface RulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialGame?: GameId;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  isOpen,
  onClose,
  initialGame = 'blackjack',
}) => {
  const [selectedGame, setSelectedGame] = useState<GameId>(initialGame);

  useEffect(() => {
    setSelectedGame(initialGame);
  }, [initialGame]);

  if (!isOpen) return null;

  const games: { id: GameId; label: string }[] = [
    { id: 'blackjack', label: 'Blackjack 21' },
    { id: 'roulette', label: 'Roulette' },
    { id: 'poker', label: "Texas Hold'em" },
    { id: 'baccarat', label: 'Baccarat' },
    { id: 'teen_patti', label: 'Teen Patti' },
    { id: 'dice', label: 'Dice Arena' },
    { id: 'slots', label: 'Royal Slots' },
    { id: 'plinko', label: 'Royal Plinko' },
    { id: 'crash', label: 'Rocket Crash' },
    { id: 'mines', label: 'Royal Mines' },
    { id: 'keno', label: 'Royal Keno' },
    { id: 'hilo', label: 'Royal Hi-Lo' },
    { id: 'horse_racing', label: 'Horse Racing' },
    { id: 'bingo', label: 'Royal Bingo' },
    { id: 'deal_no_deal', label: 'Deal or No Deal' },
    { id: 'treasure_trail', label: 'Treasure Trail' },
    { id: 'coin_pusher', label: 'Coin Pusher' },
    { id: 'scratch_cards', label: 'Scratch Cards' },
    { id: 'tower_climber', label: 'Tower Climber' },
    { id: 'blind_auction', label: 'Blind Auction' },
    { id: 'marble_grand_prix', label: 'Marble Grand Prix' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-2xl bg-[#12141c] border border-amber-500/30 rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-[#161922]">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-amber-400" />
            <h2 className="font-serif font-bold text-lg text-slate-100">Casino Rulebook & Paytables</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              soundManager.playButtonClick();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Game Tabs */}
        <div className="flex items-center gap-1 px-4 py-2 bg-[#0d0f15] border-b border-slate-800 overflow-x-auto">
          {games.map(g => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                soundManager.playButtonClick();
                setSelectedGame(g.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                selectedGame === g.id
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-sm text-slate-300 leading-relaxed">
          {selectedGame === 'blackjack' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Standard Las Vegas Blackjack Rules</h3>
              <p>
                The goal of Blackjack is to beat the dealer’s hand total without exceeding 21. Aces count as either 1 or 11, face cards (King, Queen, Jack) count as 10, and all other cards are at pip value.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Standard Payouts</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Natural Blackjack: <span className="text-amber-300 font-bold">1.5x Bonus Payout</span></li>
                    <li>• Standard Win: <span className="text-amber-300 font-bold">Even Money Payout</span></li>
                    <li>• Insurance Win: <span className="text-amber-300 font-bold">Double Protection</span></li>
                    <li>• Push (Tie): Bet returned</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Dealer & Special Rules</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Dealer must draw until at least 17</li>
                    <li>• <span className="font-semibold text-slate-200">Double Down:</span> Double your initial wager and receive exactly one final card</li>
                    <li>• <span className="font-semibold text-slate-200">Split:</span> Split any pair of equal ranks into two independent hands</li>
                    <li>• <span className="font-semibold text-slate-200">Insurance:</span> Offered when dealer shows an Ace</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'roulette' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">European Roulette (Single 0)</h3>
              <p>
                European Roulette features 37 numbered pockets from 0 to 36. Number 0 is green, while 1-36 are alternately colored red and black.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Inside Bets</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Straight Up (Single Number): <span className="text-amber-300 font-bold">35x High Payout</span></li>
                    <li>• Split (2 Numbers): <span className="text-amber-300 font-bold">17x Payout</span></li>
                    <li>• Corner (4 Numbers): <span className="text-amber-300 font-bold">8x Payout</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Outside Bets</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Red / Black: <span className="text-amber-300 font-bold">Even Money</span></li>
                    <li>• Odd / Even: <span className="text-amber-300 font-bold">Even Money</span></li>
                    <li>• 1-18 (Low) / 19-36 (High): <span className="text-amber-300 font-bold">Even Money</span></li>
                    <li>• Dozens (1-12, 13-24, 25-36): <span className="text-amber-300 font-bold">2x Payout</span></li>
                    <li>• Columns (1st, 2nd, 3rd Col): <span className="text-amber-300 font-bold">2x Payout</span></li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'poker' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Texas Hold'em Poker Rules</h3>
              <p>
                Each player is dealt two private hole cards. Five community cards are dealt face up on the board across four betting rounds: Pre-flop, Flop (3 cards), Turn (1 card), and River (1 card). The best 5-card hand wins the pot.
              </p>
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                <div className="font-semibold text-amber-400 text-xs">Official Poker Hand Rankings (High to Low):</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div>1. Royal Flush (A-K-Q-J-10 suited)</div>
                  <div>2. Straight Flush (5 in order suited)</div>
                  <div>3. Four of a Kind (e.g. 9-9-9-9)</div>
                  <div>4. Full House (Three + Pair)</div>
                  <div>5. Flush (5 of same suit)</div>
                  <div>6. Straight (5 ranks in sequence)</div>
                  <div>7. Three of a Kind</div>
                  <div>8. Two Pair</div>
                  <div>9. One Pair</div>
                  <div>10. High Card</div>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'baccarat' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Baccarat (Punto Banco) Rules</h3>
              <p>
                Wager on either the Player hand, the Banker hand, or a Tie. The hand closest to a total of 9 wins. Tens and court cards count as 0, Aces as 1. If total exceeds 9, the first digit is dropped (e.g. 7 + 8 = 15 &rarr; 5).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Standard Payouts</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Player Win: <span className="text-amber-300 font-bold">Even Money Payout</span></li>
                    <li>• Banker Win: <span className="text-amber-300 font-bold">95% Payout</span> (5% virtual commission)</li>
                    <li>• Tie: <span className="text-amber-300 font-bold">8x Payout</span></li>
                    <li>• Player / Banker Pair: <span className="text-amber-300 font-bold">11x Payout</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Official Third-Card Rules</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Natural 8 or 9 on first 2 cards: Neither draws</li>
                    <li>• Player draws a 3rd card on 0-5, stands on 6-7</li>
                    <li>• Banker drawing depends strictly on Player's 3rd card per standard casino tableau</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'dice' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Dice Arena Rules</h3>
              <p>
                Roll two 6-sided dice and predict the combined total outcome.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Categories</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Under 7 (Totals 2–6): <span className="text-amber-300 font-bold">2.0x</span></li>
                    <li>• Over 7 (Totals 8–12): <span className="text-amber-300 font-bold">2.0x</span></li>
                    <li>• Lucky 7 (Total exactly 7): <span className="text-amber-300 font-bold">5.0x</span></li>
                    <li>• Any Double (1-1, 2-2, etc.): <span className="text-amber-300 font-bold">6.0x</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Exact Sum Payouts</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Total 2 (Snake Eyes) or 12: <span className="text-amber-300 font-bold">30.0x</span></li>
                    <li>• Total 3 or 11: <span className="text-amber-300 font-bold">15.0x</span></li>
                    <li>• Total 4 or 10: <span className="text-amber-300 font-bold">10.0x</span></li>
                    <li>• Total 5 or 9: <span className="text-amber-300 font-bold">8.0x</span></li>
                    <li>• Total 6 or 8: <span className="text-amber-300 font-bold">6.0x</span></li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'slots' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Ace 5-Reel Slots</h3>
              <p>
                Spin 5 video slot reels featuring 20 active winning paylines. Match 3, 4, or 5 consecutive symbols from left to right on any payline to win payouts.
              </p>
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                <div className="font-semibold text-amber-400 text-xs">Special Symbols:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div>• <span className="text-amber-300 font-bold">Royal Crown (Wild):</span> Substitutes for all symbols except Scatter</div>
                  <div>• <span className="text-amber-300 font-bold">Gold Scatter:</span> 3 or more Scatters trigger 10 Free Spins with 2x Multiplier!</div>
                  <div>• <span className="text-amber-300 font-bold">Lucky Seven:</span> Pays up to 500x line bet for 5 of a kind</div>
                  <div>• <span className="text-amber-300 font-bold">Gold Bell:</span> Pays up to 250x line bet</div>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'teen_patti' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Teen Patti (3 Patti / Indian Poker) Rules</h3>
              <p>
                Teen Patti is a popular Indian 3-card poker game. Every player posts a Boot Amount into the pot and receives 3 private cards face down.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Blind vs. Seen (Chaal)</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-slate-200 font-semibold">Blind:</span> Cards remain hidden. Player bets 1x current stake (max 4 blind rounds).</li>
                    <li>• <span className="text-slate-200 font-semibold">Seen (Chaal):</span> Player views cards. Bet must be at least 2x current stake.</li>
                    <li>• <span className="text-slate-200 font-semibold">Raise:</span> Blind raises stake to 2x; Seen raises to 4x.</li>
                    <li>• <span className="text-slate-200 font-semibold">Sideshow:</span> Compare cards secretly with previous Seen player.</li>
                    <li>• <span className="text-slate-200 font-semibold">Pot Limit:</span> When pot reaches limit, automatic Showdown triggers!</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Official Hand Rankings (High to Low)</div>
                  <ul className="space-y-1 text-xs">
                    <li>1. <span className="text-amber-300 font-bold">Trail / Trio:</span> Three of a kind (AAA highest, 222 lowest)</li>
                    <li>2. <span className="text-amber-300 font-bold">Pure Sequence:</span> Straight Flush (A-K-Q &gt; A-2-3 down to 4-3-2 suited)</li>
                    <li>3. <span className="text-amber-300 font-bold">Sequence:</span> Normal Run (A-K-Q &gt; A-2-3 down to 4-3-2 offsuit)</li>
                    <li>4. <span className="text-purple-300 font-bold">Color / Flush:</span> 3 cards of exact same suit (beats Pair &amp; High Card)</li>
                    <li>5. <span className="text-amber-300 font-bold">Pair:</span> Two cards of identical rank + kicker</li>
                    <li>6. <span className="text-amber-300 font-bold">High Card:</span> Highest ranked individual card</li>
                    <li className="pt-1 text-[11px] text-amber-200/80 italic">• Tie rule: Show/Sideshow caller loses equal hands.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'plinko' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Plinko Rules &amp; Mechanics</h3>
              <p>
                Drop virtual coins from the top of a triangular peg pyramid. Each bounce randomly moves Left or Right with equal 50/50 probability using browser cryptographic randomness until landing in one of the bottom multiplier pockets.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Board Configuration</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Peg Rows: <span className="text-amber-300 font-bold">8 to 16 rows</span> (9 to 17 slots)</li>
                    <li>• Risk Levels: <span className="text-amber-300 font-bold">LOW, MEDIUM, HIGH</span></li>
                    <li>• Target RTP: <span className="text-emerald-400 font-bold">~97.00%</span> across all 27 boards</li>
                    <li>• Stakes: <span className="text-slate-200 font-semibold">10 – 5,000 virtual coins</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Payout &amp; Auto-Drop</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Payout = Bet &times; Landed Slot Multiplier (whole coins)</li>
                    <li>• Outer pockets offer highest multipliers; center pockets offer higher hit frequency</li>
                    <li>• Auto-Drop runs sequential drops and can be stopped anytime</li>
                    <li>• Strictly fictional virtual entertainment coins</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'crash' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Rocket Crash Rules &amp; Mechanics</h3>
              <p>
                Place a wager and launch the rocket. Watch the multiplier climb smoothly from 1.00x upward and cash out before the predetermined crash point arrives.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Flight Rules</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Stakes: <span className="text-slate-200 font-semibold">10 – 5,000 virtual coins</span></li>
                    <li>• Max Multiplier Cap: <span className="text-amber-300 font-bold">1,000.00x</span></li>
                    <li>• Cash-out strictly before crash wins Bet &times; Multiplier</li>
                    <li>• Includes ~3% immediate 1.00x crash probability (97% RTP curve)</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Auto Cash-Out &amp; Fairness Note</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Set an optional target (1.01x–1,000x) for automatic cash-out</li>
                    <li>• Crash point is determined via local <span className="font-mono text-slate-200">crypto.getRandomValues</span> prior to liftoff</li>
                    <li>• Local single-player virtual coins only; no real-money play</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'mines' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Mines Rules &amp; Mechanics</h3>
              <p>
                Uncover glowing royal diamonds across a 5×5 vault grid (25 tiles) while avoiding hidden mines. Every diamond revealed multiplies your potential payout. Cash out anytime after at least one diamond reveal, or clear all safe tiles for the maximum payout.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Board &amp; Stakes</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Board: <span className="text-slate-200 font-semibold">5×5 grid (25 tiles)</span></li>
                    <li>• Mines: <span className="text-amber-300 font-bold">Choose 1 to 24 mines</span></li>
                    <li>• Safe Tiles: <span className="text-cyan-300 font-bold">25 − Selected Mines</span></li>
                    <li>• Stakes: <span className="text-slate-200 font-semibold">10 – 5,000 virtual coins</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Multipliers, RTP &amp; Auto Play</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Survival Probability: <span className="font-mono text-slate-200">P(K) = C(S,K) / C(25,K)</span></li>
                    <li>• Multiplier: <span className="text-emerald-400 font-bold">0.97 / P(K)</span> (97% theoretical RTP)</li>
                    <li>• Payout = <span className="text-slate-200 font-semibold">Bet × Multiplier(K)</span> rounded to whole coins</li>
                    <li>• Hitting a mine ends the round; Auto Play supports target rounds, picks, and win/loss stops</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'keno' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Keno Rules &amp; Mathematical Model</h3>
              <p>
                Royal Keno is a classic casino numbers game played on an 80-number grid. Select between 1 and 10 lucky numbers (spots), then watch the royal drawing machine draw 20 unique numbers at random. Match your selections against the drawn numbers to win lucrative coin payouts!
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Selections &amp; Stakes</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Numbers: <span className="text-slate-200 font-semibold">1 to 80 interactive board</span></li>
                    <li>• Selections: <span className="text-amber-300 font-bold">Pick 1 to 10 numbers</span> (or Quick Pick)</li>
                    <li>• Draw: <span className="text-cyan-300 font-bold">20 unique balls</span> revealed per round</li>
                    <li>• Stakes: <span className="text-slate-200 font-semibold">10 – 5,000 virtual coins</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Hypergeometric Paytable &amp; Fairness</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Probability Formula: <span className="font-mono text-slate-200">P(H) = C(S,H)×C(80−S, 20−H) / C(80, 20)</span></li>
                    <li>• Theoretical RTP: <span className="text-emerald-400 font-bold">~97.00%</span> mathematically calibrated across all spots</li>
                    <li>• Top Catch: <span className="text-amber-300 font-bold">Up to 60,000x your wager</span> (10/10 hit)</li>
                    <li>• Local Cryptographic Draw: Generated using <span className="font-mono text-slate-200">crypto.getRandomValues</span> with zero duplicates</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'hilo' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Hi-Lo Rules &amp; Dynamic Odds</h3>
              <p>
                Royal Hi-Lo is a fast-paced casino card game played with a single 52-card deck (Aces high = 14). Predict whether the next card dealt will have a Higher or Lower rank than the current card. Build winning streaks to multiply your potential payout, or cash out at any time!
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Card Ranks &amp; Predictions</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Deck: <span className="text-slate-200 font-semibold">52 unique cards (No duplicates)</span></li>
                    <li>• Rank Order: <span className="text-amber-300 font-bold">2 (lowest) up to Ace (14, highest)</span></li>
                    <li>• Higher: Next card rank &gt; current card rank</li>
                    <li>• Lower: Next card rank &lt; current card rank</li>
                    <li>• <span className="text-cyan-300 font-bold">Tie Rule (Push):</span> Equal rank continues streak without win/loss or multiplier change!</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Mathematical Odds &amp; Cash Out</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Dynamic Multiplier: <span className="font-mono text-slate-200">0.97 / P(Outcome)</span> (97% RTP)</li>
                    <li>• Odds update dynamically based on the exact remaining deck composition</li>
                    <li>• Impossible predictions (e.g. Higher on Ace) are disabled</li>
                    <li>• Cash Out: Available after any winning prediction to lock in your multiplied payout</li>
                    <li>• Incorrect prediction forfeits the initial stake</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'horse_racing' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Horse Racing – Derby Rules &amp; Odds</h3>
              <p>
                Six distinct thoroughbreds race down an animated 6-lane turf track. Every race computes exact Plackett-Luce probabilities across all 720 possible finishing orders with 95% theoretical RTP.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Straight Bets</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-amber-300 font-bold">Win:</span> Selected horse finishes 1st</li>
                    <li>• <span className="text-amber-300 font-bold">Place:</span> Selected horse finishes 1st or 2nd</li>
                    <li>• <span className="text-amber-300 font-bold">Show:</span> Selected horse finishes 1st, 2nd, or 3rd</li>
                    <li>• Stakes: <span className="text-slate-200 font-semibold">10 – 5,000 virtual coins</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Exotic Multi-Horse Bets</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-amber-300 font-bold">Exacta:</span> Pick 1st &amp; 2nd in exact order</li>
                    <li>• <span className="text-amber-300 font-bold">Quinella:</span> Pick 1st &amp; 2nd in either order</li>
                    <li>• <span className="text-amber-300 font-bold">Trifecta:</span> Pick 1st, 2nd &amp; 3rd in exact order</li>
                    <li>• Outcome locked cryptographically before countdown</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'bingo' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Bingo (90-Ball) Rules &amp; Payouts</h3>
              <p>
                Play an authentic 3×9 90-ball Bingo ticket containing 15 unique numbers (5 per row). Draw balls manually or with Auto-Draw and hit cumulative challenge milestones within their call limits.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Milestone Targets (95.05% RTP)</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-amber-300 font-bold">One Line (≤ 35 calls):</span> 5.0x ticket wager</li>
                    <li>• <span className="text-amber-300 font-bold">Two Lines (≤ 55 calls):</span> 10.0x ticket wager</li>
                    <li>• <span className="text-amber-300 font-bold">Full House (≤ 75 calls):</span> 13.9x ticket wager</li>
                    <li>• <span className="text-emerald-400 font-bold">Combined Max Win:</span> 28.9x wager</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Ticket &amp; Draw Rules</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Column ranges: 1–9, 10–19, …, 80–90 ascending</li>
                    <li>• Missing an early target keeps later targets active</li>
                    <li>• Stakes: <span className="text-slate-200 font-semibold">10 – 2,000 virtual coins</span></li>
                    <li>• Unbiased 90-ball cryptographic Fisher-Yates draw</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'deal_no_deal' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Deal or No Deal – Briefcases &amp; Banker Rules</h3>
              <p>
                Place a single entry bet (10–2,000 coins), claim one personal briefcase from 26 sealed golden briefcases (0.01x up to 1,000x), and open the remaining cases across progressive rounds while negotiating dynamic Banker offers.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Rounds &amp; Briefcases</div>
                  <ul className="space-y-1 text-xs">
                    <li>• 26 unique multipliers (0.01x – 1,000x) shuffled via <span className="font-mono text-slate-200">crypto.getRandomValues</span></li>
                    <li>• Round schedule: <span className="text-amber-300 font-bold">6, 5, 4, 3, 2, then 1 per round</span></li>
                    <li>• Entry bet is deducted once; NO DEAL never charges extra</li>
                    <li>• Final 2 cases unlock <span className="text-sky-300 font-bold">KEEP MY CASE</span> or <span className="text-sky-300 font-bold">SWAP MY CASE</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Banker Offer &amp; Settlement</div>
                  <ul className="space-y-1 text-xs">
                    <li>• EV = Average of all unopened briefcases (including yours)</li>
                    <li>• Banker Offer = <span className="text-emerald-400 font-bold">Bet × (EV × 55% → 85%)</span></li>
                    <li>• Accepting DEAL pays the exact offer (original case shown for suspense only)</li>
                    <li>• Net Profit/Loss = Gross Payout − Original Bet, settled once</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'treasure_trail' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Treasure Trail – 10-Stage Adventure Rules</h3>
              <p>
                Embark on a 10-stage ancient temple expedition. At every stage, choose 1 of 3 sealed treasure doors: two doors lead safely to golden relics, while one conceals a dangerous trap.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Stages, Traps &amp; Cashout</div>
                  <ul className="space-y-1 text-xs">
                    <li>• 3 paths per stage: <span className="text-emerald-400 font-bold">2 Safe</span> and <span className="text-rose-400 font-bold">1 Trap</span></li>
                    <li>• Full 10-stage map locked before play via <span className="font-mono text-slate-200">crypto.getRandomValues</span></li>
                    <li>• After any safe stage, choose <span className="text-amber-300 font-bold">CONTINUE</span> or <span className="text-emerald-400 font-bold">COLLECT WINNINGS</span></li>
                    <li>• Selecting a trap ends the round immediately and forfeits the stake</li>
                    <li>• Clearing Stage 10 automatically settles the max reward</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Multiplier Formula (95% RTP)</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Survival Probability: <span className="font-mono text-slate-200">P(k) = (2/3)^k</span></li>
                    <li>• Gross Multiplier: <span className="font-mono text-amber-300">M(k) = 0.95 / (2/3)^k</span></li>
                    <li>• S1: 1.425× · S2: 2.1375× · S3: 3.2063× · S5: 7.214×</li>
                    <li>• S8: 24.35× · S9: 36.52× · <span className="text-amber-300 font-bold">S10: 54.7818×</span></li>
                    <li>• Gross Payout = <span className="font-mono text-slate-200">round(Bet × M(k))</span> (includes original stake)</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'coin_pusher' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Coin Pusher – Arcade Drop Rules &amp; Odds</h3>
              <p>
                Set your bet per drop (10–5,000 coins), choose any of the 5 top drop lanes, and release a coin onto the reciprocating brass pusher deck. Coins and prize tokens pushed over the front edge into the collection tray award your payout.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Published Outcome Odds (95% RTP)</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-slate-300 font-bold">No Prize:</span> 20% probability · <span className="font-mono">0.00×</span></li>
                    <li>• <span className="text-sky-300 font-bold">Small Prize:</span> 20% probability · <span className="font-mono">0.50×</span></li>
                    <li>• <span className="text-emerald-300 font-bold">Normal Prize:</span> 40% probability · <span className="font-mono">1.00×</span></li>
                    <li>• <span className="text-amber-300 font-bold">Big Prize:</span> 20% probability · <span className="font-mono">2.25×</span></li>
                    <li>• Expected Return: <span className="font-mono text-emerald-400">0.9500 (95.00% RTP)</span></li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Payouts &amp; Visual Integrity</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Outcome is locked via <span className="font-mono text-slate-200">crypto.getRandomValues</span> before drop animation</li>
                    <li>• Lane selection is visual and never alters published probabilities</li>
                    <li>• Gross Payout = <span className="font-mono text-slate-200">round(Bet × Multiplier)</span> (includes original stake)</li>
                    <li>• Net Profit/Loss = <span className="font-mono text-slate-200">Gross Payout − Bet</span>, settled once per drop</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'scratch_cards' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Scratch Cards – 6 Editions &amp; 95% RTP Rules</h3>
              <p>
                Choose from six distinct luxury scratch-off editions priced from 10 to 500 virtual coins. Scratch all 9 metallic foil panels using your mouse, finger, or the Reveal All button to uncover matching combinations.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">6 Ticket Editions</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-emerald-300 font-bold">Lucky 7 (10 c):</span> Match 3 numbers · up to 25×</li>
                    <li>• <span className="text-amber-300 font-bold">Golden Fortune (25 c):</span> Gold relics · up to 40×</li>
                    <li>• <span className="text-cyan-300 font-bold">Diamond Rush (50 c):</span> Gems + 2× Prism · up to 80×</li>
                    <li>• <span className="text-purple-300 font-bold">Royal Jackpot (100 c):</span> Imperial regalia · up to 100×</li>
                    <li>• <span className="text-rose-300 font-bold">Mega Millions (250 c):</span> Cash &amp; Double Match · up to 200×</li>
                    <li>• <span className="text-yellow-300 font-bold">Mystery Vault (500 c):</span> Vault + Master Key · up to 250×</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Fairness &amp; Payouts</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Every edition is calibrated to exact <span className="text-emerald-400 font-bold">95.00% RTP</span></li>
                    <li>• Ticket outcome is locked via <span className="font-mono text-slate-200">crypto.getRandomValues</span> upon purchase</li>
                    <li>• Decoy cells never form accidental winning matches</li>
                    <li>• Toggle Instant mode or click Reveal All for rapid play</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'tower_climber' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Tower Climber – 10-Floor Spire Rules</h3>
              <p>
                Ascend a 10-level royal tower where every floor features 3 stone tiles: 2 safe tiles and 1 hidden trap. Survive each floor to climb higher multipliers, or collect your winnings after any cleared floor.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Gameplay &amp; Reveal</div>
                  <ul className="space-y-1 text-xs">
                    <li>• All 10 floors are pre-locked via <span className="font-mono text-slate-200">crypto.getRandomValues</span> before Floor 1</li>
                    <li>• Each floor has exactly <span className="text-emerald-400 font-bold">2 Safe</span> and <span className="text-rose-400 font-bold">1 Trap</span></li>
                    <li>• Collect Winnings or Continue Climbing after every safe floor</li>
                    <li>• Clearing Floor 10 automatically settles the 54.78× summit reward</li>
                    <li>• Full 10-floor layout is revealed upon round completion</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Exact 95% RTP Multipliers</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Formula: <span className="font-mono text-amber-300">M(k) = 0.95 / (2/3)^k</span></li>
                    <li>• L1: 1.425× · L2: 2.1375× · L3: 3.2063× · L5: 7.214×</li>
                    <li>• L8: 24.35× · L9: 36.52× · <span className="text-amber-300 font-bold">L10: 54.7818×</span></li>
                    <li>• Gross Payout = <span className="font-mono text-slate-200">round(Bet × M(k))</span> (10–5,000 coins)</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'blind_auction' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Blind Auction – Mystery Boxes &amp; 3 Formats</h3>
              <p>
                Compete against 4 fair AI bidders (Conservative, Aggressive, Strategic, and Wildcard) for 5 tiers of sealed Mystery Boxes from Bronze to Royal Jackpot. Each box&apos;s hidden prize is pre-rolled from its published probability table before bidding opens.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">3 Auction Formats</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-amber-300 font-bold">Secret Blind:</span> Sealed single bid. Highest wins (earliest breaks ties); losing bids are 100% refunded.</li>
                    <li>• <span className="text-cyan-300 font-bold">Penny Auction:</span> Live open bids charge a non-refundable fee and reset the 8s timer; last bidder pays the hammer price and wins the box.</li>
                    <li>• <span className="text-rose-300 font-bold">2nd-Place Risk:</span> Highest wins, but ALL 2nd-place bidders (including 2nd-place ties) forfeit their bid! 3rd+ are refunded.</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">AI Fairness &amp; Escrow</div>
                  <ul className="space-y-1 text-xs">
                    <li>• AI opponents never peek at your sealed bid or the hidden prize inside the box</li>
                    <li>• Sealed bids are escrowed cleanly and refunded automatically if outbid (except 2nd-Place Penalty)</li>
                    <li>• 5 Mystery Box tiers: Bronze, Silver, Gold, Diamond, and Royal Jackpot (up to 25,000 coins)</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {selectedGame === 'marble_grand_prix' && (
            <div className="space-y-4">
              <h3 className="font-serif font-bold text-amber-300 text-base">Royal Marble Grand Prix – Real Rigid-Body Physics Racing</h3>
              <p>
                Eight distinct gemstone marbles (#1 Ruby through #8 Inferno) race down 6 physical circuits powered by a deterministic 60Hz Matter.js rigid-body physics engine — no scripted winners or fake animations.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Modes, Betting &amp; Settlement</div>
                  <ul className="space-y-1 text-xs">
                    <li>• <span className="text-amber-300 font-bold">Classic Race:</span> Pick 1 winning marble (10–5,000 coins). Gross Payout = <span className="font-mono text-slate-200">round(Stake × Locked Odds)</span>.</li>
                    <li>• <span className="text-emerald-300 font-bold">Podium Challenge:</span> Predict 3 distinct marbles for 1st, 2nd &amp; 3rd (Trifecta, Top-3 Box, Exacta &amp; 1st Bonus).</li>
                    <li>• <span className="text-sky-300 font-bold">Grand Prix Cup &amp; Spectator:</span> 3-race points series or free live physics viewing.</li>
                    <li>• <span className="text-rose-300 font-bold">Void Protection:</span> If no marble crosses the finish line, 100% of your stake is refunded.</li>
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="font-semibold text-amber-400 mb-1">Calibrated Odds, Physics &amp; Fairness</div>
                  <ul className="space-y-1 text-xs">
                    <li>• Decimal odds are calibrated from real headless Matter.js simulations per track with a 5% house edge (<span className="font-mono text-slate-200">0.95 / p</span>).</li>
                    <li>• Obstacles include rotators, moving gates, boost pads, real Space Circuit gravity zones, and elimination pits.</li>
                    <li>• A local seed commitment is shown pre-race and the raw seed is revealed post-race (client-side simulation, virtual coins only).</li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
