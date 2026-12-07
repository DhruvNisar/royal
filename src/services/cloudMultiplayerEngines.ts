import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Card } from '../types';
import {
  calculateBlackjackScore,
  compareTeenPattiPlayers,
  createDeck,
  evaluate7CardPokerHand,
  evaluateTeenPattiHand,
  isNaturalBlackjack,
} from '../utils/cards';
import {
  canSplitBlackjackHand,
  computePokerSidePots,
  evaluateDiceArenaPick,
  evaluateHiLoPick,
  evaluateRouletteBet,
  generateAuthoritativeHorseRace,
  getGameConfig,
  getRouletteColor,
  isValidRouletteBet,
  MpDicePredictionType,
  MpHiLoPrediction,
  MpRouletteBet,
  MultiplayerGameType,
  ROYAL_MP_HORSES,
} from './multiplayerGames';
import type {
  CloudGameSeat,
  CloudGameState,
  CloudMember,
  CloudPlayerAction,
  CloudRoom,
  GameStage,
} from './cloudMultiplayer';

function cleanCard(card: Card): Card {
  return {
    id: card.id,
    suit: card.suit,
    rank: card.rank,
    value: card.value,
  };
}

function cloneSeats(seats: Record<string, CloudGameSeat>): Record<string, CloudGameSeat> {
  const out: Record<string, CloudGameSeat> = {};
  for (const k of Object.keys(seats)) {
    const s = seats[k];
    const cloned: CloudGameSeat = {
      ...s,
      cards: Array.isArray(s.cards) ? [...s.cards] : [],
    };
    if (Array.isArray(s.splitCards)) {
      cloned.splitCards = [...s.splitCards];
    }
    out[k] = cloned;
  }
  return out;
}

// ============================================================================
// PER-PLAYER ACTION SUBMISSIONS (Roulette, Dice, Hi-Lo, Horse Racing, Teen Patti Seen)
// ============================================================================
export async function submitPlayerAction(
  roomId: string,
  uid: string,
  params: {
    roundId: string;
    gameId: MultiplayerGameType;
    actionType: CloudPlayerAction['actionType'];
    locked: boolean;
    totalBet: number;
    payload: Record<string, unknown>;
  }
): Promise<{ success: boolean; error?: string }> {
  const actionRef = doc(db, 'rooms', roomId, 'actions', uid);
  const safeTotalBet = Math.max(0, Math.min(1_000_000, Math.round(params.totalBet)));
  try {
    await setDoc(actionRef, {
      roomId,
      uid,
      roundId: params.roundId,
      gameId: params.gameId,
      actionType: params.actionType,
      locked: Boolean(params.locked),
      totalBet: safeTotalBet,
      payload: params.payload,
      updatedAt: serverTimestamp(),
    });
    return { success: true };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}/actions/${uid}`);
    } catch {
      return {
        success: false,
        error: 'Action rejected — betting may have closed or your pick is already locked.',
      };
    }
  }
}

// ============================================================================
// BLACKJACK 21 (2–5 Players · Hit, Stand, Double Down, Split)
// ============================================================================
function settleBlackjackHandAgainstDealer(
  cards: Card[],
  bet: number,
  dealerEval: { score: number; isBust: boolean },
  dealerNatural: boolean,
  isSplitHand: boolean
): { outcome: CloudGameSeat['outcome']; payout: number; rank: string } {
  const ev = calculateBlackjackScore(cards);
  const nat = !isSplitHand && isNaturalBlackjack(cards);
  if (ev.isBust) {
    return { outcome: 'lose', payout: 0, rank: `Bust (${ev.score})` };
  }
  if (nat && !dealerNatural) {
    return { outcome: 'blackjack', payout: Math.floor(bet * 2.5), rank: 'Natural Blackjack (21)' };
  }
  if (dealerNatural && !nat) {
    return { outcome: 'lose', payout: 0, rank: `${ev.score} vs Dealer BJ` };
  }
  if (dealerEval.isBust || ev.score > dealerEval.score) {
    return {
      outcome: 'win',
      payout: bet * 2,
      rank: `Beat Dealer (${ev.score} vs ${dealerEval.isBust ? 'Bust' : dealerEval.score})`,
    };
  }
  if (ev.score === dealerEval.score) {
    return { outcome: 'push', payout: bet, rank: `Push (${ev.score})` };
  }
  return { outcome: 'lose', payout: 0, rank: `${ev.score} vs Dealer ${dealerEval.score}` };
}

export function settleBlackjackState(
  roomId: string,
  roundId: string,
  roundNumber: number,
  minBet: number,
  deck: Card[],
  dealerCards: Card[],
  turnOrder: string[],
  seats: Record<string, CloudGameSeat>,
  lastActionPrefix: string
): {
  nextState: Record<string, unknown>;
  resultDoc: Record<string, unknown>;
} {
  const workingDeck = [...deck];
  const finalDealerCards = [...dealerCards];

  const hasLivePlayer = turnOrder.some(uid => {
    const s = seats[uid];
    if (!s) return false;
    const mainLive = s.status !== 'busted';
    const splitLive = Array.isArray(s.splitCards) && s.splitCards.length > 0 && s.splitStatus !== 'busted';
    return mainLive || splitLive;
  });

  if (hasLivePlayer) {
    while (
      calculateBlackjackScore(finalDealerCards).score < 17 &&
      workingDeck.length > 0 &&
      finalDealerCards.length < 12
    ) {
      const drawn = workingDeck.pop();
      if (drawn) finalDealerCards.push(cleanCard(drawn));
    }
  }

  const dealerEval = calculateBlackjackScore(finalDealerCards);
  const dealerNatural = isNaturalBlackjack(finalDealerCards);

  const settledSeats: Record<string, CloudGameSeat> = {};
  const winnerUids: string[] = [];
  const winnerNames: string[] = [];
  let totalTableStakes = 0;

  for (const uid of turnOrder) {
    const seat = { ...seats[uid] };
    const hasSplit = Array.isArray(seat.splitCards) && seat.splitCards.length > 0;
    const mainBet = hasSplit ? seat.bet - (seat.splitBet || 0) : seat.bet;
    const splitBet = hasSplit ? seat.splitBet || 0 : 0;
    totalTableStakes += seat.bet;

    const mainRes = settleBlackjackHandAgainstDealer(
      seat.cards,
      mainBet,
      dealerEval,
      dealerNatural,
      hasSplit
    );
    seat.score = calculateBlackjackScore(seat.cards).score;

    if (hasSplit && seat.splitCards) {
      const splitRes = settleBlackjackHandAgainstDealer(
        seat.splitCards,
        splitBet,
        dealerEval,
        dealerNatural,
        true
      );
      const totalPayout = mainRes.payout + splitRes.payout;
      seat.payout = totalPayout;
      seat.netDelta = totalPayout - seat.bet;
      seat.handRank = `H1: ${mainRes.rank} | H2: ${splitRes.rank}`;
      if (totalPayout > seat.bet) {
        seat.outcome = 'win';
        winnerUids.push(uid);
        winnerNames.push(seat.name);
      } else if (totalPayout === seat.bet) {
        seat.outcome = 'push';
      } else {
        seat.outcome = 'lose';
      }
    } else {
      seat.outcome = mainRes.outcome;
      seat.payout = mainRes.payout;
      seat.netDelta = mainRes.payout - seat.bet;
      seat.handRank = mainRes.rank;
      if (mainRes.outcome === 'win' || mainRes.outcome === 'blackjack') {
        winnerUids.push(uid);
        winnerNames.push(seat.name);
      }
    }

    settledSeats[uid] = seat;
  }

  const summary =
    winnerNames.length > 0
      ? `Dealer ${dealerEval.isBust ? 'Busted' : dealerEval.score} — Winners: ${winnerNames.join(', ')}`
      : `Dealer won with ${dealerEval.score} (No player beat the house)`;

  return {
    nextState: {
      roomId,
      gameId: 'blackjack',
      roundId,
      roundNumber,
      phase: 'round_over',
      stage: 'showdown',
      minBet,
      pot: totalTableStakes,
      currentBet: 0,
      currentTurnUid: '',
      turnOrder,
      deck: workingDeck,
      dealerCards: finalDealerCards,
      communityCards: [],
      seats: settledSeats,
      winnerUids,
      lastAction: `${lastActionPrefix} ${summary}`.slice(0, 160),
      updatedAt: serverTimestamp(),
    },
    resultDoc: {
      roomId,
      roundId,
      roundNumber,
      gameId: 'blackjack',
      summary: summary.slice(0, 200),
      pot: totalTableStakes,
      winnerNames: winnerNames.slice(0, 8),
      createdAt: serverTimestamp(),
    },
  };
}

export async function performBlackjackAction(
  roomId: string,
  uid: string,
  action: 'hit' | 'stand' | 'double' | 'split'
): Promise<{ success: boolean; error?: string }> {
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const snap = await tx.get(gameStateRef);
      if (!snap.exists()) return { success: false, error: 'No active game round.' };
      const state = snap.data() as Omit<CloudGameState, 'updatedAt'>;

      if (state.phase !== 'playing' || state.gameId !== 'blackjack') {
        return { success: false, error: 'Round is not accepting Blackjack moves.' };
      }
      if (state.currentTurnUid !== uid) {
        return { success: false, error: 'It is not your turn.' };
      }

      const seats = cloneSeats(state.seats);
      const seat = seats[uid];
      if (!seat) return { success: false, error: 'Seat not found.' };

      const deck = [...state.deck];
      let pot = state.pot;
      let actionDesc = '';
      const hasSplit = Array.isArray(seat.splitCards) && seat.splitCards.length > 0;
      const activeHandIdx = seat.activeHandIndex ?? 0;

      if (action === 'split') {
        if (hasSplit || !canSplitBlackjackHand(seat.cards)) {
          return { success: false, error: 'Split requires an initial pair of matching cards.' };
        }
        const splitCard = seat.cards.pop()!;
        const draw1 = deck.pop();
        const draw2 = deck.pop();
        if (draw1) seat.cards.push(cleanCard(draw1));
        const hand2: Card[] = [splitCard];
        if (draw2) hand2.push(cleanCard(draw2));

        const baseBet = seat.bet;
        pot += baseBet;
        seat.bet = baseBet * 2;
        seat.splitBet = baseBet;
        seat.splitCards = hand2;
        seat.activeHandIndex = 0;
        const ev1 = calculateBlackjackScore(seat.cards);
        const ev2 = calculateBlackjackScore(hand2);
        seat.score = ev1.score;
        seat.status = ev1.score === 21 ? 'stood' : 'playing';
        seat.splitStatus = ev2.score === 21 ? 'stood' : 'playing';
        seat.handRank = `Split (${ev1.score} / ${ev2.score})`;
        actionDesc = `${seat.name} split their pair!`;

        if (seat.status === 'stood' && seat.splitStatus === 'playing') {
          seat.activeHandIndex = 1;
        }
      } else {
        const playingSecond = hasSplit && activeHandIdx === 1;
        const targetCards = playingSecond ? seat.splitCards! : seat.cards;
        const currentStatus = playingSecond ? seat.splitStatus : seat.status;
        if (currentStatus !== 'playing') {
          return { success: false, error: 'This hand is already complete.' };
        }

        if (action === 'hit') {
          const drawn = deck.pop();
          if (drawn) targetCards.push(cleanCard(drawn));
          const ev = calculateBlackjackScore(targetCards);
          if (!playingSecond) seat.score = ev.score;
          seat.hasActed = true;
          const nextHandStatus: CloudGameSeat['status'] = ev.isBust
            ? 'busted'
            : ev.score === 21
            ? 'stood'
            : 'playing';
          if (playingSecond) {
            seat.splitStatus = nextHandStatus;
          } else {
            seat.status = nextHandStatus;
          }
          actionDesc = ev.isBust
            ? `${seat.name} ${hasSplit ? `Hand ${activeHandIdx + 1} ` : ''}busted (${ev.score}).`
            : `${seat.name} ${hasSplit ? `Hand ${activeHandIdx + 1} ` : ''}hit (${ev.score}).`;
        } else if (action === 'double') {
          if (targetCards.length !== 2) {
            return { success: false, error: 'Double down is only allowed on 2 cards.' };
          }
          const addBet = playingSecond ? seat.splitBet || state.minBet : hasSplit ? seat.bet - (seat.splitBet || 0) : seat.bet;
          pot += addBet;
          seat.bet += addBet;
          if (playingSecond) {
            seat.splitBet = (seat.splitBet || 0) + addBet;
          }
          const drawn = deck.pop();
          if (drawn) targetCards.push(cleanCard(drawn));
          const ev = calculateBlackjackScore(targetCards);
          if (!playingSecond) seat.score = ev.score;
          seat.hasActed = true;
          const nextHandStatus: CloudGameSeat['status'] = ev.isBust ? 'busted' : 'stood';
          if (playingSecond) {
            seat.splitStatus = nextHandStatus;
          } else {
            seat.status = nextHandStatus;
          }
          actionDesc = `${seat.name} doubled down (${ev.score}).`;
        } else {
          const ev = calculateBlackjackScore(targetCards);
          if (!playingSecond) seat.score = ev.score;
          seat.hasActed = true;
          if (playingSecond) {
            seat.splitStatus = 'stood';
          } else {
            seat.status = 'stood';
          }
          actionDesc = `${seat.name} ${hasSplit ? `Hand ${activeHandIdx + 1} ` : ''}stood on ${ev.score}.`;
        }

        // If split and Hand 1 finished, switch to Hand 2!
        if (hasSplit && !playingSecond && seat.status !== 'playing' && seat.splitStatus === 'playing') {
          seat.activeHandIndex = 1;
          seat.handRank = `Playing Split Hand 2`;
        } else if (!hasSplit) {
          seat.handRank =
            seat.status === 'busted'
              ? `Bust (${seat.score})`
              : seat.status === 'stood'
              ? `Stood (${seat.score})`
              : `${seat.score}`;
        }
      }

      const seatStillPlaying =
        seat.status === 'playing' ||
        (Array.isArray(seat.splitCards) && seat.splitCards.length > 0 && seat.splitStatus === 'playing');

      if (seatStillPlaying) {
        tx.set(gameStateRef, {
          ...state,
          pot,
          deck,
          seats,
          lastAction: actionDesc.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      const currentIdx = state.turnOrder.indexOf(uid);
      let nextTurnUid = '';
      for (let i = currentIdx + 1; i < state.turnOrder.length; i++) {
        const cUid = state.turnOrder[i];
        const cs = seats[cUid];
        if (cs && (cs.status === 'playing' || cs.splitStatus === 'playing')) {
          nextTurnUid = cUid;
          break;
        }
      }

      if (nextTurnUid) {
        tx.set(gameStateRef, {
          ...state,
          pot,
          deck,
          seats,
          currentTurnUid: nextTurnUid,
          lastAction: `${actionDesc} ${seats[nextTurnUid].name}'s turn.`.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      const settled = settleBlackjackState(
        roomId,
        state.roundId,
        state.roundNumber,
        state.minBet,
        deck,
        state.dealerCards,
        state.turnOrder,
        seats,
        actionDesc
      );
      tx.set(gameStateRef, settled.nextState);
      tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), settled.resultDoc);
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Action rejected — verify it is your turn and try again.' };
    }
  }
}

// ============================================================================
// TEXAS HOLD'EM POKER (2–6 Players · Blinds, Dealer Rotation, Private Hands, All-In & Side Pots)
// ============================================================================
export async function performPokerAction(
  roomId: string,
  uid: string,
  action: 'fold' | 'check_call' | 'raise' | 'all_in',
  raiseAmount?: number
): Promise<{ success: boolean; error?: string }> {
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const snap = await tx.get(gameStateRef);
      if (!snap.exists()) return { success: false, error: 'No active poker hand.' };
      const state = snap.data() as Omit<CloudGameState, 'updatedAt'>;

      if (state.phase !== 'playing' || state.gameId !== 'poker') {
        return { success: false, error: 'Hand is not accepting Poker moves.' };
      }
      if (state.currentTurnUid !== uid) {
        return { success: false, error: 'It is not your turn.' };
      }

      const seats = cloneSeats(state.seats);
      const seat = seats[uid];
      if (!seat || seat.status === 'folded' || seat.status === 'all_in') {
        return { success: false, error: 'You cannot act on this street.' };
      }

      let pot = state.pot;
      let currentBet = state.currentBet;
      const deck = [...state.deck];
      const communityCards = [...state.communityCards];
      let stage: GameStage = state.stage;
      const payload: Record<string, unknown> = { ...(state.payload || {}) };
      const remainingStack = Math.max(0, seat.chipsRemaining ?? 0);
      let actionDesc = '';

      if (action === 'fold') {
        seat.status = 'folded';
        seat.hasActed = true;
        seat.handRank = 'Folded';
        actionDesc = `${seat.name} folded.`;
      } else if (action === 'all_in') {
        const shove = Math.max(0, remainingStack);
        seat.streetBet += shove;
        seat.bet += shove;
        seat.chipsRemaining = 0;
        pot += shove;
        seat.status = 'all_in';
        seat.hasActed = true;
        seat.handRank = `All-In (${seat.bet})`;
        if (seat.streetBet > currentBet) {
          currentBet = seat.streetBet;
          for (const otherUid of state.turnOrder) {
            if (otherUid !== uid && seats[otherUid]?.status === 'playing') {
              seats[otherUid].hasActed = false;
            }
          }
        }
        actionDesc = `${seat.name} went ALL-IN (${shove})!`;
      } else if (action === 'check_call') {
        const needed = Math.max(0, currentBet - seat.streetBet);
        const actualPay = Math.min(needed, remainingStack);
        seat.streetBet += actualPay;
        seat.bet += actualPay;
        seat.chipsRemaining = Math.max(0, remainingStack - actualPay);
        pot += actualPay;
        seat.hasActed = true;
        if (actualPay > 0 && seat.chipsRemaining === 0) {
          seat.status = 'all_in';
          seat.handRank = `All-In (${seat.bet})`;
          actionDesc = `${seat.name} called all-in (${actualPay}).`;
        } else {
          actionDesc = actualPay > 0 ? `${seat.name} called ${actualPay}.` : `${seat.name} checked.`;
        }
      } else {
        const inc = Math.max(state.minBet, Math.round(raiseAmount ?? state.minBet));
        const target = currentBet + inc;
        const needed = Math.max(0, target - seat.streetBet);
        const actualPay = Math.min(needed, remainingStack);
        seat.streetBet += actualPay;
        seat.bet += actualPay;
        seat.chipsRemaining = Math.max(0, remainingStack - actualPay);
        pot += actualPay;
        seat.hasActed = true;
        if (seat.streetBet > currentBet) {
          currentBet = seat.streetBet;
          for (const otherUid of state.turnOrder) {
            if (otherUid !== uid && seats[otherUid]?.status === 'playing') {
              seats[otherUid].hasActed = false;
            }
          }
        }
        if (seat.chipsRemaining === 0) {
          seat.status = 'all_in';
          seat.handRank = `All-In (${seat.bet})`;
          actionDesc = `${seat.name} raised all-in to ${seat.streetBet}!`;
        } else {
          actionDesc = `${seat.name} raised to ${currentBet}.`;
        }
      }

      // Recompute live side pots preview
      payload.sidePots = computePokerSidePots(
        state.turnOrder.map(id => ({
          uid: id,
          bet: seats[id]?.bet ?? 0,
          folded: seats[id]?.status === 'folded',
        }))
      );

      const nonFoldedUids = state.turnOrder.filter(id => seats[id]?.status !== 'folded');
      const activeBettingUids = state.turnOrder.filter(id => seats[id]?.status === 'playing');

      // Case 1: Only 1 non-folded player remains -> immediate win by fold!
      if (nonFoldedUids.length === 1) {
        const winnerUid = nonFoldedUids[0];
        const winnerSeat = seats[winnerUid];
        for (const id of state.turnOrder) {
          const s = seats[id];
          if (id === winnerUid) {
            s.outcome = 'win';
            s.payout = pot;
            s.netDelta = pot - s.bet;
            s.handRank = 'Won by Fold';
          } else {
            s.outcome = 'lose';
            s.payout = 0;
            s.netDelta = -s.bet;
          }
        }
        const summary = `${winnerSeat.name} won ${pot.toLocaleString()} chips (opponents folded).`;
        tx.set(gameStateRef, {
          ...state,
          phase: 'round_over',
          stage: 'showdown',
          pot,
          currentBet,
          currentTurnUid: '',
          deck,
          communityCards,
          seats,
          winnerUids: [winnerUid],
          lastAction: `${actionDesc} ${summary}`.slice(0, 160),
          payload,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
          roomId,
          roundId: state.roundId,
          roundNumber: state.roundNumber,
          gameId: 'poker',
          summary: summary.slice(0, 200),
          pot,
          winnerNames: [winnerSeat.name],
          createdAt: serverTimestamp(),
        });
        return { success: true };
      }

      const streetComplete = activeBettingUids.every(
        id => seats[id].hasActed && seats[id].streetBet === currentBet
      );

      if (streetComplete) {
        // If fewer than 2 players can still bet (everyone else all-in), run out remaining board to Showdown!
        const allInRunout = activeBettingUids.length <= 1;

        if (allInRunout || stage === 'river') {
          while (communityCards.length < 5 && deck.length > 0) {
            const c = deck.pop();
            if (c) communityCards.push(cleanCard(c));
          }
          payload.showdownPending = true;
          tx.set(gameStateRef, {
            ...state,
            phase: 'playing',
            stage: 'showdown',
            pot,
            currentBet: 0,
            currentTurnUid: '',
            deck,
            communityCards,
            seats,
            lastAction: `${actionDesc} Moving to Showdown...`.slice(0, 160),
            payload,
            updatedAt: serverTimestamp(),
          });
          return { success: true };
        }

        if (stage === 'preflop') {
          stage = 'flop';
          for (let i = 0; i < 3; i++) {
            const c = deck.pop();
            if (c) communityCards.push(cleanCard(c));
          }
        } else if (stage === 'flop') {
          stage = 'turn';
          const c = deck.pop();
          if (c) communityCards.push(cleanCard(c));
        } else if (stage === 'turn') {
          stage = 'river';
          const c = deck.pop();
          if (c) communityCards.push(cleanCard(c));
        }

        currentBet = 0;
        for (const id of activeBettingUids) {
          seats[id].streetBet = 0;
          seats[id].hasActed = false;
        }
        // Post-flop action starts first active player left of Dealer button
        const dealerIdx = typeof payload.dealerIndex === 'number' ? payload.dealerIndex : 0;
        let firstPostFlop = activeBettingUids[0];
        for (let step = 1; step <= state.turnOrder.length; step++) {
          const cand = state.turnOrder[(dealerIdx + step) % state.turnOrder.length];
          if (seats[cand]?.status === 'playing') {
            firstPostFlop = cand;
            break;
          }
        }

        tx.set(gameStateRef, {
          ...state,
          stage,
          pot,
          currentBet,
          currentTurnUid: firstPostFlop,
          deck,
          communityCards,
          seats,
          lastAction: `${actionDesc} Dealing ${stage.toUpperCase()}. ${seats[firstPostFlop].name} to act.`.slice(0, 160),
          payload,
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      const startIdx = state.turnOrder.indexOf(uid);
      let nextTurnUid = activeBettingUids[0];
      for (let step = 1; step <= state.turnOrder.length; step++) {
        const cand = state.turnOrder[(startIdx + step) % state.turnOrder.length];
        if (seats[cand]?.status === 'playing') {
          nextTurnUid = cand;
          break;
        }
      }

      tx.set(gameStateRef, {
        ...state,
        stage,
        pot,
        currentBet,
        currentTurnUid: nextTurnUid,
        deck,
        communityCards,
        seats,
        lastAction: `${actionDesc} ${seats[nextTurnUid].name}'s turn.`.slice(0, 160),
        payload,
        updatedAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Move rejected — verify it is your turn and try again.' };
    }
  }
}

/**
 * Host resolves Poker Showdown by reading active players' privateHands docs,
 * revealing non-folded hands into seats, evaluating 7-card hands, and paying side pots!
 */
export async function finalizePokerShowdown(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false, error: 'Missing room/state.' };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) {
        return { success: false, error: 'Only host can settle showdown.' };
      }
      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'poker' || state.phase !== 'playing' || state.stage !== 'showdown') {
        return { success: true }; // Already resolved
      }

      const seats = cloneSeats(state.seats);
      const nonFoldedUids = state.turnOrder.filter(id => seats[id]?.status !== 'folded');

      // Read all non-folded private hands inside transaction
      const privateSnaps = await Promise.all(
        nonFoldedUids.map(id => tx.get(doc(db, 'rooms', roomId, 'privateHands', id)))
      );

      const evalMap: Record<string, { score: number; name: string }> = {};
      nonFoldedUids.forEach((id, idx) => {
        const pData = privateSnaps[idx].exists() ? (privateSnaps[idx].data() as { cards?: Card[] }) : null;
        const holeCards = Array.isArray(pData?.cards) ? pData!.cards : seats[id].cards;
        seats[id].cards = holeCards.map(cleanCard);
        const ev = evaluate7CardPokerHand([...seats[id].cards, ...state.communityCards]);
        seats[id].score = ev.score;
        seats[id].handRank = ev.name;
        evalMap[id] = { score: ev.score, name: ev.name };
      });

      const sidePots = computePokerSidePots(
        state.turnOrder.map(id => ({
          uid: id,
          bet: seats[id]?.bet ?? 0,
          folded: seats[id]?.status === 'folded',
        }))
      );

      const payoutsByUid: Record<string, number> = {};
      for (const id of state.turnOrder) payoutsByUid[id] = 0;

      for (const sp of sidePots) {
        const eligible = sp.eligibleUids.filter(id => evalMap[id]);
        if (eligible.length === 0) continue;
        let best = -1;
        let winners: string[] = [];
        for (const id of eligible) {
          const sc = evalMap[id].score;
          if (sc > best) {
            best = sc;
            winners = [id];
          } else if (sc === best) {
            winners.push(id);
          }
        }
        const share = Math.floor(sp.amount / winners.length);
        let remainder = sp.amount - share * winners.length;
        for (const wId of winners) {
          payoutsByUid[wId] += share + (remainder > 0 ? 1 : 0);
          if (remainder > 0) remainder--;
        }
      }

      const winnerUids: string[] = [];
      const winnerNames: string[] = [];
      for (const id of state.turnOrder) {
        const s = seats[id];
        const pay = payoutsByUid[id] || 0;
        s.payout = pay;
        s.netDelta = pay - s.bet;
        if (pay > 0) {
          s.outcome = pay === s.bet ? 'push' : 'win';
          winnerUids.push(id);
          winnerNames.push(s.name);
        } else {
          s.outcome = 'lose';
        }
      }

      const topWinner = winnerUids[0];
      const winningHandName = topWinner ? seats[topWinner].handRank : 'Best Hand';
      const summary =
        winnerNames.length > 1
          ? `Split Pot (${state.pot.toLocaleString()}): ${winnerNames.join(' & ')} (${winningHandName})`
          : `${winnerNames[0] || 'Winner'} won ${state.pot.toLocaleString()} chips with ${winningHandName}!`;

      const payload: Record<string, unknown> = {
        ...(state.payload || {}),
        sidePots,
        showdownPending: false,
      };

      tx.set(gameStateRef, {
        ...state,
        phase: 'round_over',
        stage: 'showdown',
        currentBet: 0,
        currentTurnUid: '',
        seats,
        winnerUids,
        lastAction: summary.slice(0, 160),
        payload,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
        roomId,
        roundId: state.roundId,
        roundNumber: state.roundNumber,
        gameId: 'poker',
        summary: summary.slice(0, 200),
        pot: state.pot,
        winnerNames: winnerNames.slice(0, 8),
        createdAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Failed to settle Poker showdown.' };
    }
  }
}

// ============================================================================
// TEEN PATTI ROYAL (2–6 Players · Blind/Seen, Chaal, Raise, Fold, Sideshow, Show)
// ============================================================================
export async function performTeenPattiAction(
  roomId: string,
  uid: string,
  action: 'chaal' | 'raise' | 'fold' | 'sideshow_request' | 'sideshow_accept' | 'sideshow_decline' | 'show',
  seenUidsFromActions: string[] = []
): Promise<{ success: boolean; error?: string }> {
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const snap = await tx.get(gameStateRef);
      if (!snap.exists()) return { success: false, error: 'No active Teen Patti hand.' };
      const state = snap.data() as Omit<CloudGameState, 'updatedAt'>;

      if (state.phase !== 'playing' || state.gameId !== 'teen_patti') {
        return { success: false, error: 'Table is not accepting Teen Patti moves.' };
      }
      if (state.currentTurnUid !== uid) {
        return { success: false, error: 'It is not your turn.' };
      }

      const seats = cloneSeats(state.seats);
      for (const sUid of seenUidsFromActions) {
        if (seats[sUid]) seats[sUid].isSeen = true;
      }
      const seat = seats[uid];
      if (!seat || seat.status === 'folded') {
        return { success: false, error: 'You are already folded.' };
      }

      const payload: Record<string, unknown> = { ...(state.payload || {}) };
      let currentStake = state.currentBet || state.minBet;
      let pot = state.pot;
      let stage: GameStage = state.stage;
      let actionDesc = '';

      const activeUids = state.turnOrder.filter(id => seats[id]?.status === 'playing');

      const findNextActive = (fromUid: string): string => {
        const idx = state.turnOrder.indexOf(fromUid);
        for (let step = 1; step <= state.turnOrder.length; step++) {
          const cand = state.turnOrder[(idx + step) % state.turnOrder.length];
          if (seats[cand]?.status === 'playing') return cand;
        }
        return activeUids[0] || '';
      };

      const findPrevActive = (fromUid: string): string => {
        const idx = state.turnOrder.indexOf(fromUid);
        for (let step = 1; step <= state.turnOrder.length; step++) {
          const cand =
            state.turnOrder[(idx - step + state.turnOrder.length) % state.turnOrder.length];
          if (seats[cand]?.status === 'playing') return cand;
        }
        return '';
      };

      // Handle Sideshow Response if stage === 'sideshow'
      if (stage === 'sideshow') {
        const pending = payload.pendingSideshow as
          | { requesterUid: string; targetUid: string; status: string }
          | undefined;
        if (!pending || pending.targetUid !== uid) {
          return { success: false, error: 'No sideshow awaiting your response.' };
        }
        if (action === 'sideshow_decline') {
          const nextUid = findNextActive(pending.requesterUid);
          payload.pendingSideshow = null;
          tx.set(gameStateRef, {
            ...state,
            stage: 'player_turns',
            currentTurnUid: nextUid,
            seats,
            lastAction: `${seat.name} declined Sideshow. ${seats[nextUid].name}'s turn.`.slice(0, 160),
            payload,
            updatedAt: serverTimestamp(),
          });
          return { success: true };
        }
        if (action === 'sideshow_accept') {
          payload.pendingSideshow = { ...pending, status: 'accepted' };
          tx.set(gameStateRef, {
            ...state,
            stage: 'sideshow',
            currentTurnUid: '',
            seats,
            lastAction: `${seat.name} accepted Sideshow! Comparing hands...`.slice(0, 160),
            payload,
            updatedAt: serverTimestamp(),
          });
          return { success: true };
        }
        return { success: false, error: 'Please Accept or Decline the Sideshow request.' };
      }

      // Normal turn actions
      const myCost = seat.isSeen ? currentStake * 2 : currentStake;

      if (action === 'fold') {
        seat.status = 'folded';
        seat.handRank = 'Packed (Folded)';
        actionDesc = `${seat.name} packed.`;
      } else if (action === 'chaal') {
        seat.bet += myCost;
        seat.streetBet = myCost;
        pot += myCost;
        seat.hasActed = true;
        actionDesc = seat.isSeen
          ? `${seat.name} played Chaal (${myCost}).`
          : `${seat.name} played Blind (${myCost}).`;
      } else if (action === 'raise') {
        const maxStake = state.minBet * 16;
        const nextStake = Math.min(maxStake, currentStake * 2);
        currentStake = nextStake;
        const raiseCost = seat.isSeen ? currentStake * 2 : currentStake;
        seat.bet += raiseCost;
        seat.streetBet = raiseCost;
        pot += raiseCost;
        seat.hasActed = true;
        actionDesc = seat.isSeen
          ? `${seat.name} raised Chaal to ${raiseCost}!`
          : `${seat.name} raised Blind to ${raiseCost}!`;
      } else if (action === 'sideshow_request') {
        if (activeUids.length < 3) {
          return { success: false, error: 'Sideshow requires at least 3 active players (use Show for 2 players).' };
        }
        const prevUid = findPrevActive(uid);
        if (!seat.isSeen || !prevUid || !seats[prevUid]?.isSeen) {
          return { success: false, error: 'Sideshow is only valid when both you and the previous player are Seen.' };
        }
        seat.bet += myCost;
        seat.streetBet = myCost;
        pot += myCost;
        payload.pendingSideshow = {
          requesterUid: uid,
          targetUid: prevUid,
          status: 'pending',
        };
        tx.set(gameStateRef, {
          ...state,
          stage: 'sideshow',
          pot,
          currentBet: currentStake,
          currentTurnUid: prevUid,
          seats,
          lastAction: `${seat.name} requested a Sideshow with ${seats[prevUid].name}!`.slice(0, 160),
          payload,
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      } else if (action === 'show') {
        if (activeUids.length !== 2) {
          return { success: false, error: 'Show is only allowed when exactly 2 active players remain.' };
        }
        seat.bet += myCost;
        seat.streetBet = myCost;
        pot += myCost;
        payload.showCallerUid = uid;
        payload.showdownPending = true;
        tx.set(gameStateRef, {
          ...state,
          stage: 'showdown',
          pot,
          currentBet: currentStake,
          currentTurnUid: '',
          seats,
          lastAction: `${seat.name} called SHOW (${myCost})! Revealing hands...`.slice(0, 160),
          payload,
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      const remainingActive = state.turnOrder.filter(id => seats[id]?.status === 'playing');
      if (remainingActive.length === 1) {
        const winnerUid = remainingActive[0];
        const winnerSeat = seats[winnerUid];
        for (const id of state.turnOrder) {
          const s = seats[id];
          if (id === winnerUid) {
            s.outcome = 'win';
            s.payout = pot;
            s.netDelta = pot - s.bet;
            s.handRank = 'Won (Opponents Packed)';
          } else {
            s.outcome = 'lose';
            s.payout = 0;
            s.netDelta = -s.bet;
          }
        }
        const summary = `${winnerSeat.name} won ${pot.toLocaleString()} coins (opponents packed).`;
        tx.set(gameStateRef, {
          ...state,
          phase: 'round_over',
          stage: 'showdown',
          pot,
          currentBet: currentStake,
          currentTurnUid: '',
          seats,
          winnerUids: [winnerUid],
          lastAction: `${actionDesc} ${summary}`.slice(0, 160),
          payload,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
          roomId,
          roundId: state.roundId,
          roundNumber: state.roundNumber,
          gameId: 'teen_patti',
          summary: summary.slice(0, 200),
          pot,
          winnerNames: [winnerSeat.name],
          createdAt: serverTimestamp(),
        });
        return { success: true };
      }

      const nextTurnUid = findNextActive(uid);
      tx.set(gameStateRef, {
        ...state,
        stage: 'player_turns',
        pot,
        currentBet: currentStake,
        currentTurnUid: nextTurnUid,
        seats,
        lastAction: `${actionDesc} ${seats[nextTurnUid].name}'s turn.`.slice(0, 160),
        payload,
        updatedAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Teen Patti action failed — verify it is your turn.' };
    }
  }
}

export async function finalizeTeenPattiResolution(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) return { success: false };

      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'teen_patti' || state.phase !== 'playing') return { success: true };

      const seats = cloneSeats(state.seats);
      const payload: Record<string, unknown> = { ...(state.payload || {}) };

      // Case A: Accepted Sideshow comparison
      const pending = payload.pendingSideshow as
        | { requesterUid: string; targetUid: string; status: string }
        | null
        | undefined;
      if (state.stage === 'sideshow' && pending && pending.status === 'accepted') {
        const [reqSnap, tgtSnap] = await Promise.all([
          tx.get(doc(db, 'rooms', roomId, 'privateHands', pending.requesterUid)),
          tx.get(doc(db, 'rooms', roomId, 'privateHands', pending.targetUid)),
        ]);
        const reqCards = ((reqSnap.data() as { cards?: Card[] })?.cards || []).map(cleanCard);
        const tgtCards = ((tgtSnap.data() as { cards?: Card[] })?.cards || []).map(cleanCard);

        const cmp = compareTeenPattiPlayers(
          { id: pending.requesterUid, name: seats[pending.requesterUid].name, cards: reqCards },
          { id: pending.targetUid, name: seats[pending.targetUid].name, cards: tgtCards },
          pending.requesterUid
        );

        seats[cmp.loserId].status = 'folded';
        seats[cmp.loserId].handRank = `Lost Sideshow (${cmp.loserHandName})`;
        payload.pendingSideshow = null;
        payload.lastSideshowResult = cmp.explanation;

        const idx = state.turnOrder.indexOf(pending.requesterUid);
        let nextTurnUid = '';
        for (let step = 1; step <= state.turnOrder.length; step++) {
          const cand = state.turnOrder[(idx + step) % state.turnOrder.length];
          if (seats[cand]?.status === 'playing') {
            nextTurnUid = cand;
            break;
          }
        }

        tx.set(gameStateRef, {
          ...state,
          stage: 'player_turns',
          currentTurnUid: nextTurnUid,
          seats,
          lastAction: `Sideshow: ${cmp.winnerName} beat ${cmp.loserName}! ${seats[nextTurnUid]?.name || ''}'s turn.`.slice(0, 160),
          payload,
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      // Case B: Showdown between remaining active players
      if (state.stage === 'showdown') {
        const activeUids = state.turnOrder.filter(id => seats[id]?.status === 'playing');
        const handSnaps = await Promise.all(
          activeUids.map(id => tx.get(doc(db, 'rooms', roomId, 'privateHands', id)))
        );
        const cardsByUid: Record<string, Card[]> = {};
        activeUids.forEach((id, i) => {
          const cards = ((handSnaps[i].data() as { cards?: Card[] })?.cards || []).map(cleanCard);
          cardsByUid[id] = cards;
          seats[id].cards = cards;
          const ev = evaluateTeenPattiHand(cards);
          seats[id].score = ev.score;
          seats[id].handRank = ev.name;
        });

        let winnerUid = activeUids[0];
        let explanation = '';
        if (activeUids.length === 2) {
          const callerUid = typeof payload.showCallerUid === 'string' ? payload.showCallerUid : undefined;
          const cmp = compareTeenPattiPlayers(
            { id: activeUids[0], name: seats[activeUids[0]].name, cards: cardsByUid[activeUids[0]] },
            { id: activeUids[1], name: seats[activeUids[1]].name, cards: cardsByUid[activeUids[1]] },
            callerUid
          );
          winnerUid = cmp.winnerId;
          explanation = cmp.explanation;
        } else {
          let best = -1;
          for (const id of activeUids) {
            if (seats[id].score > best) {
              best = seats[id].score;
              winnerUid = id;
            }
          }
          explanation = `${seats[winnerUid].name} won with ${seats[winnerUid].handRank}`;
        }

        for (const id of state.turnOrder) {
          const s = seats[id];
          if (id === winnerUid) {
            s.outcome = 'win';
            s.payout = state.pot;
            s.netDelta = state.pot - s.bet;
          } else {
            s.outcome = 'lose';
            s.payout = 0;
            s.netDelta = -s.bet;
          }
        }

        payload.showdownPending = false;
        const summary = `${seats[winnerUid].name} won ${state.pot.toLocaleString()} coins — ${explanation}`;
        tx.set(gameStateRef, {
          ...state,
          phase: 'round_over',
          stage: 'showdown',
          currentTurnUid: '',
          seats,
          winnerUids: [winnerUid],
          lastAction: summary.slice(0, 160),
          payload,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
          roomId,
          roundId: state.roundId,
          roundNumber: state.roundNumber,
          gameId: 'teen_patti',
          summary: summary.slice(0, 200),
          pot: state.pot,
          winnerNames: [seats[winnerUid].name],
          createdAt: serverTimestamp(),
        });
        return { success: true };
      }

      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Could not finalize Teen Patti resolution.' };
    }
  }
}

// ============================================================================
// EUROPEAN ROULETTE (2–8 Players · Authoritative Single-Zero 0–36 Spin)
// ============================================================================
export async function resolveRouletteSpin(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  // Pre-fetch all submitted bets outside transaction (Firestore client transactions require known doc refs)
  const actionsSnap = await getDocs(
    query(collection(db, 'rooms', roomId, 'actions'), where('roomId', '==', roomId), limit(10))
  );
  const actionsByUid: Record<string, Record<string, unknown>> = {};
  actionsSnap.docs.forEach(d => {
    actionsByUid[d.id] = d.data() as Record<string, unknown>;
  });

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) {
        return { success: false, error: 'Only host can spin the wheel.' };
      }

      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'roulette' || state.phase !== 'playing' || state.stage !== 'betting') {
        return { success: true };
      }

      const winningNumber = Math.floor(Math.random() * 37); // 0..36 European single-zero
      const winningColor = getRouletteColor(winningNumber);
      const seats = cloneSeats(state.seats);
      const winnerUids: string[] = [];
      const winnerNames: string[] = [];
      const playerBetsSummary: Record<string, MpRouletteBet[]> = {};
      let totalPot = 0;

      for (const uid of state.turnOrder) {
        const seat = seats[uid];
        const act = actionsByUid[uid];
        const validBets: MpRouletteBet[] = [];

        if (act && act.roundId === state.roundId && act.actionType === 'roulette_bets') {
          const rawBets = ((act.payload as Record<string, unknown>)?.bets || []) as MpRouletteBet[];
          for (const b of rawBets.slice(0, 20)) {
            if (isValidRouletteBet(b)) validBets.push(b);
          }
        }

        playerBetsSummary[uid] = validBets;
        const wager = validBets.reduce((s, b) => s + b.amount, 0);
        const payout = validBets.reduce((s, b) => s + evaluateRouletteBet(b, winningNumber), 0);
        totalPot += wager;

        seat.bet = wager;
        seat.payout = payout;
        seat.netDelta = payout - wager;
        seat.score = payout;
        if (wager === 0) {
          seat.outcome = 'push';
          seat.handRank = 'No bets placed';
        } else if (payout > wager) {
          seat.outcome = 'win';
          seat.handRank = `Won ${payout.toLocaleString()} on #${winningNumber}`;
          winnerUids.push(uid);
          winnerNames.push(seat.name);
        } else if (payout > 0) {
          seat.outcome = 'push';
          seat.handRank = `Returned ${payout.toLocaleString()}`;
        } else {
          seat.outcome = 'lose';
          seat.handRank = `Missed (${winningNumber} ${winningColor.toUpperCase()})`;
        }
      }

      const prevHistory = Array.isArray(state.payload?.history)
        ? (state.payload!.history as number[])
        : [];
      const nextHistory = [winningNumber, ...prevHistory].slice(0, 12);

      const summary =
        winnerNames.length > 0
          ? `Wheel landed ${winningNumber} (${winningColor.toUpperCase()}) — Winners: ${winnerNames.join(', ')}`
          : `Wheel landed ${winningNumber} (${winningColor.toUpperCase()}) — House swept the table`;

      tx.set(gameStateRef, {
        ...state,
        phase: 'round_over',
        stage: 'spinning',
        pot: totalPot,
        currentTurnUid: '',
        seats,
        winnerUids,
        lastAction: summary.slice(0, 160),
        payload: {
          ...(state.payload || {}),
          winningNumber,
          winningColor,
          spinStartedAt: Date.now(),
          spinDurationMs: 4200,
          history: nextHistory,
          playerBets: playerBetsSummary,
        },
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
        roomId,
        roundId: state.roundId,
        roundNumber: state.roundNumber,
        gameId: 'roulette',
        summary: summary.slice(0, 200),
        pot: totalPot,
        winnerNames: winnerNames.slice(0, 8),
        createdAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Could not spin European Roulette wheel.' };
    }
  }
}

// ============================================================================
// DICE ARENA (2–6 Players · Multi-Round Timed 2d6 Prediction Battle)
// ============================================================================
export async function resolveDiceArenaStep(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  const actionsSnap = await getDocs(
    query(collection(db, 'rooms', roomId, 'actions'), where('roomId', '==', roomId), limit(10))
  );
  const actionsByUid: Record<string, Record<string, unknown>> = {};
  actionsSnap.docs.forEach(d => {
    actionsByUid[d.id] = d.data() as Record<string, unknown>;
  });

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) return { success: false };

      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'dice' || state.phase !== 'playing' || state.stage !== 'betting') {
        return { success: true };
      }

      const payload: Record<string, unknown> = { ...(state.payload || {}) };
      const matchRound = Number(payload.matchRound || 1);
      const totalRounds = Number(payload.totalRounds || 5);
      const stepRoundId = String(payload.stepRoundId || `${state.roundId}_r${matchRound}`);

      const die1 = Math.floor(Math.random() * 6) + 1;
      const die2 = Math.floor(Math.random() * 6) + 1;
      const total = die1 + die2;

      const seats = cloneSeats(state.seats);
      let pot = state.pot;
      const roundPicks: Record<string, { label: string; correct: boolean; points: number; bet: number; payout: number }> = {};

      for (const uid of state.turnOrder) {
        const seat = seats[uid];
        const act = actionsByUid[uid];
        if (act && act.roundId === stepRoundId && act.actionType === 'dice_pick') {
          const p = (act.payload || {}) as { prediction?: MpDicePredictionType; exactTotal?: number };
          const wager = Math.max(0, Math.min(100000, Math.round(Number(act.totalBet || state.minBet))));
          const ev = evaluateDiceArenaPick(p.prediction || 'high', p.exactTotal, die1, die2);
          const stepPayout = ev.isCorrect ? Math.floor(wager * ev.multiplier) : 0;

          seat.bet += wager;
          seat.payout += stepPayout;
          seat.netDelta = seat.payout - seat.bet;
          seat.score = (seat.score || 0) + ev.points;
          seat.handRank = ev.isCorrect
            ? `${ev.label} HIT! (+${ev.points} pts)`
            : `${ev.label} missed (Rolled ${total})`;
          pot += wager;
          roundPicks[uid] = {
            label: ev.label,
            correct: ev.isCorrect,
            points: ev.points,
            bet: wager,
            payout: stepPayout,
          };
        } else {
          seat.handRank = 'No prediction locked';
          roundPicks[uid] = { label: 'Skipped', correct: false, points: 0, bet: 0, payout: 0 };
        }
      }

      const prevHistory = Array.isArray(payload.roundHistory)
        ? (payload.roundHistory as Array<Record<string, unknown>>)
        : [];
      const nextHistory = [
        ...prevHistory,
        { round: matchRound, die1, die2, total, isDouble: die1 === die2 },
      ].slice(-10);

      const isFinalRound = matchRound >= totalRounds;
      let winnerUids: string[] = [];
      let winnerNames: string[] = [];

      if (isFinalRound) {
        let topScore = -1;
        for (const uid of state.turnOrder) {
          const sc = seats[uid].score || 0;
          if (sc > topScore) {
            topScore = sc;
            winnerUids = [uid];
          } else if (sc === topScore) {
            winnerUids.push(uid);
          }
        }
        for (const uid of state.turnOrder) {
          const s = seats[uid];
          if (winnerUids.includes(uid)) {
            s.outcome = 'win';
            winnerNames.push(s.name);
          } else if (s.netDelta >= 0 && s.payout > 0) {
            s.outcome = 'push';
          } else {
            s.outcome = 'lose';
          }
        }
      }

      const summary = isFinalRound
        ? `Dice Arena Match Over! Rolled ${die1}+${die2}=${total} — Champion: ${winnerNames.join(', ')} (${seats[winnerUids[0]]?.score || 0} pts)`
        : `Round ${matchRound}/${totalRounds}: Rolled ${die1} + ${die2} = ${total}${die1 === die2 ? ' (DOUBLES!)' : ''}`;

      tx.set(gameStateRef, {
        ...state,
        phase: isFinalRound ? 'round_over' : 'playing',
        stage: isFinalRound ? 'showdown' : 'rolling',
        pot,
        currentTurnUid: '',
        seats,
        winnerUids,
        lastAction: summary.slice(0, 160),
        payload: {
          ...payload,
          die1,
          die2,
          total,
          rollStartedAt: Date.now(),
          roundPicks,
          roundHistory: nextHistory,
        },
        updatedAt: serverTimestamp(),
      });

      if (isFinalRound) {
        tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
          roomId,
          roundId: state.roundId,
          roundNumber: state.roundNumber,
          gameId: 'dice',
          summary: summary.slice(0, 200),
          pot,
          winnerNames: winnerNames.slice(0, 8),
          createdAt: serverTimestamp(),
        });
      }
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Failed to roll Dice Arena round.' };
    }
  }
}

export async function advanceDiceArenaStep(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');
  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) return { success: false };
      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'dice' || state.phase !== 'playing' || state.stage !== 'rolling') {
        return { success: true };
      }

      const payload: Record<string, unknown> = { ...(state.payload || {}) };
      const nextRound = Number(payload.matchRound || 1) + 1;
      const totalRounds = Number(payload.totalRounds || 5);
      const betTimerSec = Number(payload.betTimerSec || 15);
      const stepRoundId = `${state.roundId}_r${nextRound}`;

      tx.set(gameStateRef, {
        ...state,
        stage: 'betting',
        lastAction: `Round ${nextRound}/${totalRounds}: Lock your dice predictions now!`,
        payload: {
          ...payload,
          matchRound: nextRound,
          stepRoundId,
          bettingEndsAt: Date.now() + betTimerSec * 1000,
          roundPicks: {},
        },
        updatedAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch {
    return { success: false, error: 'Could not advance to next Dice Arena round.' };
  }
}

// ============================================================================
// ROYAL HI-LO (2–6 Players · Shared Card Sequence, Ace High, Streaks & Leaderboard)
// ============================================================================
export async function resolveHiLoStep(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  const actionsSnap = await getDocs(
    query(collection(db, 'rooms', roomId, 'actions'), where('roomId', '==', roomId), limit(10))
  );
  const actionsByUid: Record<string, Record<string, unknown>> = {};
  actionsSnap.docs.forEach(d => {
    actionsByUid[d.id] = d.data() as Record<string, unknown>;
  });

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) return { success: false };

      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'hilo' || state.phase !== 'playing' || state.stage !== 'betting') {
        return { success: true };
      }

      const payload: Record<string, unknown> = { ...(state.payload || {}) };
      const stepNumber = Number(payload.stepNumber || 1);
      const totalRounds = Number(payload.totalRounds || 7);
      const stepRoundId = String(payload.stepRoundId || `${state.roundId}_s${stepNumber}`);

      const deck = [...state.deck];
      const communityCards = [...state.communityCards];
      const prevCard = communityCards[communityCards.length - 1];
      const nextCard = cleanCard(deck.pop() || createDeck(1)[0]);
      communityCards.push(nextCard);

      const seats = cloneSeats(state.seats);
      let pot = state.pot;
      const stepResults: Record<string, { pick: string; correct: boolean; points: number; streak: number }> = {};

      for (const uid of state.turnOrder) {
        const seat = seats[uid];
        const act = actionsByUid[uid];
        const prevStreak = seat.streak || 0;

        if (act && act.roundId === stepRoundId && act.actionType === 'hilo_pick') {
          const pick = ((act.payload as Record<string, unknown>)?.prediction as MpHiLoPrediction) || 'higher';
          const wager = Math.max(0, Math.min(100000, Math.round(Number(act.totalBet || state.minBet))));
          const ev = evaluateHiLoPick(prevCard, nextCard, pick, prevStreak);
          const stepPayout = ev.isCorrect ? Math.floor(wager * ev.multiplier) : 0;

          seat.bet += wager;
          seat.payout += stepPayout;
          seat.netDelta = seat.payout - seat.bet;
          seat.score = (seat.score || 0) + ev.points;
          seat.streak = ev.nextStreak;
          seat.bestStreak = Math.max(seat.bestStreak || 0, ev.nextStreak);
          seat.handRank = ev.outcomeText;
          pot += wager;
          stepResults[uid] = {
            pick,
            correct: ev.isCorrect,
            points: ev.points,
            streak: ev.nextStreak,
          };
        } else {
          seat.streak = 0;
          seat.handRank = 'No prediction locked';
          stepResults[uid] = { pick: 'none', correct: false, points: 0, streak: 0 };
        }
      }

      const isFinalStep = stepNumber >= totalRounds;
      let winnerUids: string[] = [];
      let winnerNames: string[] = [];

      if (isFinalStep) {
        let bestPts = -1;
        for (const uid of state.turnOrder) {
          const pts = seats[uid].score || 0;
          if (pts > bestPts) {
            bestPts = pts;
            winnerUids = [uid];
          } else if (pts === bestPts) {
            winnerUids.push(uid);
          }
        }
        for (const uid of state.turnOrder) {
          const s = seats[uid];
          if (winnerUids.includes(uid)) {
            s.outcome = 'win';
            winnerNames.push(s.name);
          } else if (s.netDelta >= 0 && s.payout > 0) {
            s.outcome = 'push';
          } else {
            s.outcome = 'lose';
          }
        }
      }

      const summary = isFinalStep
        ? `Royal Hi-Lo Complete! Final Card ${nextCard.rank} — Champion: ${winnerNames.join(', ')} (${seats[winnerUids[0]]?.score || 0} pts)`
        : `Card #${stepNumber}/${totalRounds} revealed: ${nextCard.rank} (from ${prevCard.rank})`;

      tx.set(gameStateRef, {
        ...state,
        phase: isFinalStep ? 'round_over' : 'playing',
        stage: isFinalStep ? 'showdown' : 'revealing',
        pot,
        currentTurnUid: '',
        deck,
        communityCards: communityCards.slice(-12),
        seats,
        winnerUids,
        lastAction: summary.slice(0, 160),
        payload: {
          ...payload,
          revealStartedAt: Date.now(),
          stepResults,
        },
        updatedAt: serverTimestamp(),
      });

      if (isFinalStep) {
        tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
          roomId,
          roundId: state.roundId,
          roundNumber: state.roundNumber,
          gameId: 'hilo',
          summary: summary.slice(0, 200),
          pot,
          winnerNames: winnerNames.slice(0, 8),
          createdAt: serverTimestamp(),
        });
      }
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Failed to reveal next Royal Hi-Lo card.' };
    }
  }
}

export async function advanceHiLoStep(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');
  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) return { success: false };
      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'hilo' || state.phase !== 'playing' || state.stage !== 'revealing') {
        return { success: true };
      }

      const payload: Record<string, unknown> = { ...(state.payload || {}) };
      const nextStep = Number(payload.stepNumber || 1) + 1;
      const totalRounds = Number(payload.totalRounds || 7);
      const betTimerSec = Number(payload.betTimerSec || 15);
      const stepRoundId = `${state.roundId}_s${nextStep}`;

      tx.set(gameStateRef, {
        ...state,
        stage: 'betting',
        lastAction: `Card ${nextStep}/${totalRounds}: Predict Higher, Lower, or Equal!`,
        payload: {
          ...payload,
          stepNumber: nextStep,
          stepRoundId,
          bettingEndsAt: Date.now() + betTimerSec * 1000,
          stepResults: {},
        },
        updatedAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch {
    return { success: false, error: 'Could not advance to next Hi-Lo card.' };
  }
}

// ============================================================================
// ROYAL HORSE RACING (2–8 Players · Authoritative Synchronized Race Keyframes)
// ============================================================================
export async function resolveHorseRace(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  const actionsSnap = await getDocs(
    query(collection(db, 'rooms', roomId, 'actions'), where('roomId', '==', roomId), limit(10))
  );
  const actionsByUid: Record<string, Record<string, unknown>> = {};
  actionsSnap.docs.forEach(d => {
    actionsByUid[d.id] = d.data() as Record<string, unknown>;
  });

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return { success: false };
      if ((roomSnap.data() as Record<string, unknown>).hostId !== hostUid) {
        return { success: false, error: 'Only host can start the race.' };
      }

      const state = stateSnap.data() as Omit<CloudGameState, 'updatedAt'>;
      if (state.gameId !== 'horse_racing' || state.phase !== 'playing' || state.stage !== 'betting') {
        return { success: true };
      }

      const race = generateAuthoritativeHorseRace();
      const winningHorseNum = race.finishOrder[0];
      const winningHorse =
        ROYAL_MP_HORSES.find(h => h.number === winningHorseNum) || ROYAL_MP_HORSES[0];

      const seats = cloneSeats(state.seats);
      const winnerUids: string[] = [];
      const winnerNames: string[] = [];
      const picksByUid: Record<string, { horseNumber: number; bet: number }> = {};
      let totalPot = 0;

      for (const uid of state.turnOrder) {
        const seat = seats[uid];
        const act = actionsByUid[uid];
        if (act && act.roundId === state.roundId && act.actionType === 'horse_pick') {
          const horseNum = Math.max(
            1,
            Math.min(6, Math.round(Number((act.payload as Record<string, unknown>)?.horseNumber || 1)))
          );
          const wager = Math.max(0, Math.min(100000, Math.round(Number(act.totalBet || state.minBet))));
          const chosenHorse = ROYAL_MP_HORSES.find(h => h.number === horseNum) || ROYAL_MP_HORSES[0];
          const won = horseNum === winningHorseNum;
          const payout = won ? Math.floor(wager * chosenHorse.winMultiplier) : 0;

          picksByUid[uid] = { horseNumber: horseNum, bet: wager };
          totalPot += wager;
          seat.bet = wager;
          seat.payout = payout;
          seat.netDelta = payout - wager;
          seat.score = won ? payout : 0;
          seat.outcome = won ? 'win' : 'lose';
          seat.handRank = won
            ? `Backed #${horseNum} ${chosenHorse.name} — WINNER! (${chosenHorse.winMultiplier}x)`
            : `Backed #${horseNum} ${chosenHorse.name} (Finished #${race.finishOrder.indexOf(horseNum) + 1})`;
          if (won) {
            winnerUids.push(uid);
            winnerNames.push(seat.name);
          }
        } else {
          seat.bet = 0;
          seat.payout = 0;
          seat.netDelta = 0;
          seat.outcome = 'push';
          seat.handRank = 'Spectating race';
        }
      }

      const summary =
        winnerNames.length > 0
          ? `#${winningHorse.number} ${winningHorse.name} won the Grand Derby! Winners: ${winnerNames.join(', ')}`
          : `#${winningHorse.number} ${winningHorse.name} won the Grand Derby!`;

      tx.set(gameStateRef, {
        ...state,
        phase: 'round_over',
        stage: 'racing',
        pot: totalPot,
        currentTurnUid: '',
        seats,
        winnerUids,
        lastAction: summary.slice(0, 160),
        payload: {
          ...(state.payload || {}),
          finishOrder: race.finishOrder,
          keyframes: race.keyframes,
          raceStartedAt: Date.now(),
          raceDurationMs: race.raceDurationMs,
          picks: picksByUid,
          winningHorseNumber: winningHorseNum,
        },
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
        roomId,
        roundId: state.roundId,
        roundNumber: state.roundNumber,
        gameId: 'horse_racing',
        summary: summary.slice(0, 200),
        pot: totalPot,
        winnerNames: winnerNames.slice(0, 8),
        createdAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Could not launch Royal Horse Race.' };
    }
  }
}

// ============================================================================
// UNIFIED ROUND STARTER FOR ALL 7 MULTIPLAYER GAMES
// ============================================================================
export function buildInitialRoundTransaction(
  room: CloudRoom,
  members: CloudMember[],
  nextRoundNumber: number,
  roundId: string,
  prevPayload?: Record<string, unknown>
): {
  gameStateDoc: Record<string, unknown>;
  privateHands: Array<{ uid: string; cards: Card[] }>;
  instantResultDoc?: Record<string, unknown>;
} {
  const cfg = getGameConfig(room.gameId);
  const seated = members.slice(0, cfg.maxPlayers);
  const turnOrder = seated.map(m => m.uid);
  const betTimerSec = room.settings?.betTimerSec ?? cfg.defaultBetTimerSec;
  const totalRounds = room.settings?.totalRounds ?? cfg.defaultTotalRounds;

  // 1. BLACKJACK 21 (2–5 players)
  if (room.gameId === 'blackjack') {
    const deck = createDeck(2).map(cleanCard);
    const dealerCards: Card[] = [deck.pop()!, deck.pop()!];
    const seats: Record<string, CloudGameSeat> = {};
    let totalPot = 0;

    for (const m of seated) {
      const cards = [deck.pop()!, deck.pop()!];
      const ev = calculateBlackjackScore(cards);
      const nat = isNaturalBlackjack(cards);
      totalPot += room.minBet;
      seats[m.uid] = {
        uid: m.uid,
        name: m.name,
        avatar: m.avatar,
        cards,
        bet: room.minBet,
        streetBet: room.minBet,
        status: nat ? 'blackjack' : 'playing',
        hasActed: nat,
        score: ev.score,
        handRank: nat ? 'Natural 21!' : `${ev.score}`,
        outcome: 'pending',
        payout: 0,
        netDelta: 0,
      };
    }

    const firstTurnUid = turnOrder.find(id => seats[id].status === 'playing') || '';
    if (!firstTurnUid) {
      const settled = settleBlackjackState(
        room.id,
        roundId,
        nextRoundNumber,
        room.minBet,
        deck,
        dealerCards,
        turnOrder,
        seats,
        'Instant Blackjack!'
      );
      return {
        gameStateDoc: settled.nextState,
        privateHands: [],
        instantResultDoc: settled.resultDoc,
      };
    }

    return {
      gameStateDoc: {
        roomId: room.id,
        gameId: 'blackjack',
        roundId,
        roundNumber: nextRoundNumber,
        phase: 'playing',
        stage: 'player_turns',
        minBet: room.minBet,
        pot: totalPot,
        currentBet: 0,
        currentTurnUid: firstTurnUid,
        turnOrder,
        deck,
        dealerCards,
        communityCards: [],
        seats,
        winnerUids: [],
        lastAction: `Round #${nextRoundNumber} dealt! ${seats[firstTurnUid].name}'s turn.`,
        updatedAt: serverTimestamp(),
      },
      privateHands: [],
    };
  }

  // 2. TEXAS HOLD'EM POKER (2–6 players · Dealer Rotation, SB/BB, Private Hands)
  if (room.gameId === 'poker') {
    const deck = createDeck(1).map(cleanCard);
    const dealerIndex = (nextRoundNumber - 1) % turnOrder.length;
    const isHeadsUp = turnOrder.length === 2;
    const sbIndex = isHeadsUp ? dealerIndex : (dealerIndex + 1) % turnOrder.length;
    const bbIndex = isHeadsUp ? (dealerIndex + 1) % turnOrder.length : (dealerIndex + 2) % turnOrder.length;
    const firstTurnIndex = isHeadsUp ? dealerIndex : (dealerIndex + 3) % turnOrder.length;

    const sbAmount = Math.max(10, Math.floor(room.minBet / 2));
    const bbAmount = room.minBet;
    const seats: Record<string, CloudGameSeat> = {};
    const privateHands: Array<{ uid: string; cards: Card[] }> = [];
    let pot = 0;

    seated.forEach((m, idx) => {
      const hole = [deck.pop()!, deck.pop()!];
      privateHands.push({ uid: m.uid, cards: hole });

      const startingStack = Math.max(room.minBet * 4, m.chips || room.minBet * 20);
      let blind = 0;
      if (idx === sbIndex) blind = Math.min(sbAmount, startingStack);
      if (idx === bbIndex) blind = Math.min(bbAmount, startingStack);
      pot += blind;

      seats[m.uid] = {
        uid: m.uid,
        name: m.name,
        avatar: m.avatar,
        cards: [], // Private cards stored ONLY in privateHands/{uid} until showdown!
        bet: blind,
        streetBet: blind,
        chipsRemaining: Math.max(0, startingStack - blind),
        status: startingStack - blind <= 0 ? 'all_in' : 'playing',
        hasActed: false,
        score: 0,
        handRank: idx === sbIndex ? 'Small Blind' : idx === bbIndex ? 'Big Blind' : '',
        outcome: 'pending',
        payout: 0,
        netDelta: 0,
      };
    });

    const firstTurnUid = turnOrder[firstTurnIndex];
    return {
      gameStateDoc: {
        roomId: room.id,
        gameId: 'poker',
        roundId,
        roundNumber: nextRoundNumber,
        phase: 'playing',
        stage: 'preflop',
        minBet: room.minBet,
        pot,
        currentBet: bbAmount,
        currentTurnUid: firstTurnUid,
        turnOrder,
        deck,
        dealerCards: [],
        communityCards: [],
        seats,
        winnerUids: [],
        lastAction: `Hand #${nextRoundNumber} dealt (SB ${sbAmount} / BB ${bbAmount}). ${seats[firstTurnUid].name} to act.`,
        payload: {
          dealerIndex,
          dealerUid: turnOrder[dealerIndex],
          sbUid: turnOrder[sbIndex],
          bbUid: turnOrder[bbIndex],
          sbAmount,
          bbAmount,
          sidePots: [{ amount: pot, eligibleUids: turnOrder }],
          showdownPending: false,
        },
        updatedAt: serverTimestamp(),
      },
      privateHands,
    };
  }

  // 3. TEEN PATTI ROYAL (2–6 players · 3 Private Cards, Boot, Blind/Seen, Sideshow)
  if (room.gameId === 'teen_patti') {
    const deck = createDeck(1).map(cleanCard);
    const dealerIndex = (nextRoundNumber - 1) % turnOrder.length;
    const firstTurnUid = turnOrder[(dealerIndex + 1) % turnOrder.length];
    const seats: Record<string, CloudGameSeat> = {};
    const privateHands: Array<{ uid: string; cards: Card[] }> = [];
    let pot = 0;

    for (const m of seated) {
      const hand = [deck.pop()!, deck.pop()!, deck.pop()!];
      privateHands.push({ uid: m.uid, cards: hand });
      pot += room.minBet;
      seats[m.uid] = {
        uid: m.uid,
        name: m.name,
        avatar: m.avatar,
        cards: [], // Stored ONLY in privateHands/{uid}
        bet: room.minBet,
        streetBet: room.minBet,
        isSeen: false,
        status: 'playing',
        hasActed: false,
        score: 0,
        handRank: 'Blind',
        outcome: 'pending',
        payout: 0,
        netDelta: 0,
      };
    }

    return {
      gameStateDoc: {
        roomId: room.id,
        gameId: 'teen_patti',
        roundId,
        roundNumber: nextRoundNumber,
        phase: 'playing',
        stage: 'player_turns',
        minBet: room.minBet,
        pot,
        currentBet: room.minBet, // Current Blind stake (Seen Chaal = 2x)
        currentTurnUid: firstTurnUid,
        turnOrder,
        deck: [],
        dealerCards: [],
        communityCards: [],
        seats,
        winnerUids: [],
        lastAction: `Teen Patti Hand #${nextRoundNumber} (Boot ${room.minBet}). ${seats[firstTurnUid].name} to act.`,
        payload: {
          dealerUid: turnOrder[dealerIndex],
          pendingSideshow: null,
          showdownPending: false,
        },
        updatedAt: serverTimestamp(),
      },
      privateHands,
    };
  }

  // 4. EUROPEAN ROULETTE (2–8 players)
  if (room.gameId === 'roulette') {
    const seats: Record<string, CloudGameSeat> = {};
    for (const m of seated) {
      seats[m.uid] = {
        uid: m.uid,
        name: m.name,
        avatar: m.avatar,
        cards: [],
        bet: 0,
        streetBet: 0,
        status: 'playing',
        hasActed: false,
        score: 0,
        handRank: 'Placing bets...',
        outcome: 'pending',
        payout: 0,
        netDelta: 0,
      };
    }
    const prevHistory = Array.isArray(prevPayload?.history) ? (prevPayload!.history as number[]) : [];
    return {
      gameStateDoc: {
        roomId: room.id,
        gameId: 'roulette',
        roundId,
        roundNumber: nextRoundNumber,
        phase: 'playing',
        stage: 'betting',
        minBet: room.minBet,
        pot: 0,
        currentBet: room.minBet,
        currentTurnUid: '',
        turnOrder,
        deck: [],
        dealerCards: [],
        communityCards: [],
        seats,
        winnerUids: [],
        lastAction: `Roulette Spin #${nextRoundNumber}: Place & lock bets before countdown ends!`,
        payload: {
          bettingEndsAt: Date.now() + betTimerSec * 1000,
          betTimerSec,
          winningNumber: null,
          winningColor: null,
          spinStartedAt: null,
          spinDurationMs: 4200,
          history: prevHistory,
        },
        updatedAt: serverTimestamp(),
      },
      privateHands: [],
    };
  }

  // 5. DICE ARENA (2–6 players · Multi-Round)
  if (room.gameId === 'dice') {
    const seats: Record<string, CloudGameSeat> = {};
    for (const m of seated) {
      seats[m.uid] = {
        uid: m.uid,
        name: m.name,
        avatar: m.avatar,
        cards: [],
        bet: 0,
        streetBet: 0,
        status: 'playing',
        hasActed: false,
        score: 0,
        handRank: 'Choosing prediction...',
        outcome: 'pending',
        payout: 0,
        netDelta: 0,
      };
    }
    const safeRounds = Math.max(1, Math.min(10, totalRounds));
    const stepRoundId = `${roundId}_r1`;
    return {
      gameStateDoc: {
        roomId: room.id,
        gameId: 'dice',
        roundId,
        roundNumber: nextRoundNumber,
        phase: 'playing',
        stage: 'betting',
        minBet: room.minBet,
        pot: 0,
        currentBet: room.minBet,
        currentTurnUid: '',
        turnOrder,
        deck: [],
        dealerCards: [],
        communityCards: [],
        seats,
        winnerUids: [],
        lastAction: `Dice Arena Match #${nextRoundNumber} · Round 1/${safeRounds}: Lock predictions!`,
        payload: {
          matchRound: 1,
          totalRounds: safeRounds,
          stepRoundId,
          betTimerSec,
          bettingEndsAt: Date.now() + betTimerSec * 1000,
          die1: null,
          die2: null,
          total: null,
          roundPicks: {},
          roundHistory: [],
        },
        updatedAt: serverTimestamp(),
      },
      privateHands: [],
    };
  }

  // 6. ROYAL HI-LO (2–6 players · Shared Deck Sequence, Ace High)
  if (room.gameId === 'hilo') {
    const deck = createDeck(1).map(cleanCard);
    const firstCard = deck.pop()!;
    const seats: Record<string, CloudGameSeat> = {};
    for (const m of seated) {
      seats[m.uid] = {
        uid: m.uid,
        name: m.name,
        avatar: m.avatar,
        cards: [],
        bet: 0,
        streetBet: 0,
        status: 'playing',
        hasActed: false,
        score: 0,
        streak: 0,
        bestStreak: 0,
        handRank: 'Locking prediction...',
        outcome: 'pending',
        payout: 0,
        netDelta: 0,
      };
    }
    const safeRounds = Math.max(1, Math.min(10, totalRounds));
    const stepRoundId = `${roundId}_s1`;
    return {
      gameStateDoc: {
        roomId: room.id,
        gameId: 'hilo',
        roundId,
        roundNumber: nextRoundNumber,
        phase: 'playing',
        stage: 'betting',
        minBet: room.minBet,
        pot: 0,
        currentBet: room.minBet,
        currentTurnUid: '',
        turnOrder,
        deck,
        dealerCards: [],
        communityCards: [firstCard],
        seats,
        winnerUids: [],
        lastAction: `Royal Hi-Lo Match #${nextRoundNumber} · Card 1/${safeRounds}: Base card is ${firstCard.rank}!`,
        payload: {
          stepNumber: 1,
          totalRounds: safeRounds,
          stepRoundId,
          betTimerSec,
          bettingEndsAt: Date.now() + betTimerSec * 1000,
          stepResults: {},
        },
        updatedAt: serverTimestamp(),
      },
      privateHands: [],
    };
  }

  // 7. ROYAL HORSE RACING (2–8 players)
  const seats: Record<string, CloudGameSeat> = {};
  for (const m of seated) {
    seats[m.uid] = {
      uid: m.uid,
      name: m.name,
      avatar: m.avatar,
      cards: [],
      bet: 0,
      streetBet: 0,
      status: 'playing',
      hasActed: false,
      score: 0,
      handRank: 'Selecting horse...',
      outcome: 'pending',
      payout: 0,
      netDelta: 0,
    };
  }
  return {
    gameStateDoc: {
      roomId: room.id,
      gameId: 'horse_racing',
      roundId,
      roundNumber: nextRoundNumber,
      phase: 'playing',
      stage: 'betting',
      minBet: room.minBet,
      pot: 0,
      currentBet: room.minBet,
      currentTurnUid: '',
      turnOrder,
      deck: [],
      dealerCards: [],
      communityCards: [],
      seats,
      winnerUids: [],
      lastAction: `Grand Derby Race #${nextRoundNumber}: Select your Royal Thoroughbred!`,
      payload: {
        betTimerSec,
        bettingEndsAt: Date.now() + betTimerSec * 1000,
        finishOrder: [],
        keyframes: {},
        raceStartedAt: null,
        raceDurationMs: 8500,
        picks: {},
      },
      updatedAt: serverTimestamp(),
    },
    privateHands: [],
  };
}
