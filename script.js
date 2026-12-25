
// ======================================
// UNO FRIENDS - ONLINE MULTIPLAYER
// ======================================

// 1. SUPABASE SOZLAMALARI

const SUPABASE_URL = "https://yjpiwbzjfejomgsehenf.supabase.co";
const SUPABASE_KEY = "sb_publishable_7mYx-E2inSXT_Kr_MSGiUw_ktslsQse";


const db = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

const $ = (id) => document.getElementById(id);

console.log("Supabase:", window.supabase);
console.log("URL:", SUPABASE_URL);
console.log("KEY:", SUPABASE_KEY.substring(0, 15));

let room = null;
let roomId = null;
let myId = localStorage.getItem("uno_player_id");

if (!myId) {
  myId = crypto.randomUUID();
  localStorage.setItem("uno_player_id", myId);
}

let subscription = null;
let busy = false;
let pendingCard = null;

const colors = ["red", "blue", "green", "yellow"];


function showScreen(id) {
  ["home", "lobby", "game"].forEach(screen => {
    $(screen).classList.add("hidden");
  });
  $(id).classList.remove("hidden");
}

function message(text) {
  $("homeMessage").textContent = text;
}

// 2. KARTALAR

function createDeck() {
  const deck = [];

  colors.forEach(color => {
    deck.push({ c: color, v: "0" });

    for (let i = 1; i <= 9; i++) {
      deck.push({ c: color, v: String(i) });
      deck.push({ c: color, v: String(i) });
    }

    ["skip", "reverse", "draw2"].forEach(type => {
      deck.push({ c: color, v: type });
      deck.push({ c: color, v: type });
    });
  });

  for (let i = 0; i < 4; i++) {
    deck.push({ c: "wild", v: "wild" });
    deck.push({ c: "wild", v: "draw4" });
  }

  return shuffle(deck);
}

function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function makeInitialState(player) {
  const deck = createDeck();

  const players = [{
    id: myId,
    name: player,
    hand: [],
    saidUno: false
  }];

  // Har bir o'yinchiga 7 tadan karta

  players.forEach(p => {
    p.hand = deck.splice(0, 7);
  });

  let first = deck.pop();

  while (first.v === "wild" || first.v === "draw4") {
    deck.unshift(first);
    first = deck.pop();
  }

  return {
    players,
    deck,
    discard: [first],
    current: 0,
    direction: 1,
    activeColor: first.c,
    status: "waiting",
    winner: null,
    message: "Do‘stlaringizni kuting!"
  };
}

// 3. XONA YARATISH

async function createRoom() {
  const name = $("playerName").value.trim();

  if (!name) {
    message("Avval ismingizni yozing!");
    return;
  }

  message("Xona yaratilmoqda...");

  try {
    const code = Math.random()
      .toString(36)
      .substring(2, 8)
      .toUpperCase();

    const state = makeInitialState(name);

    const { data, error } = await db
      .from("rooms")
      .insert({
        code,
        state
      })
      .select()
      .single();

    if (error) throw error;

    room = data;
    roomId = data.id;

    connectRoom();
    renderLobby();

  } catch (error) {
    message("Xato: " + error.message);
  }
}

// 4. XONAGA QO'SHILISH

async function joinRoom() {
  const name = $("playerName").value.trim();
  const code = $("roomCode").value.trim().toUpperCase();

  if (!name || !code) {
    message("Ism va xona kodini kiriting!");
    return;
  }

  message("Xonaga ulanmoqda...");

  try {
    const { data, error } = await db
      .from("rooms")
      .select("*")
      .eq("code", code)
      .single();

    if (error || !data) {
      throw new Error("Bunday xona topilmadi!");
    }

    room = data;
    roomId = data.id;

    const state = room.state;

    if (state.status !== "waiting") {
      throw new Error("Bu o‘yin allaqachon boshlangan!");
    }

    if (state.players.some(p => p.id === myId)) {
      throw new Error("Siz bu xonada allaqachon borsiz!");
    }

    if (state.players.length >= 4) {
      throw new Error("Xona to‘la! Maksimum 4 kishi.");
    }

    state.players.push({
      id: myId,
      name,
      hand: [],
      saidUno: false
    });

    await saveState(state);
    renderLobby();

    connectRoom();

  } catch (error) {
    room = null;
    roomId = null;
    message(error.message);
  }
}

// 5. REALTIME ULANISH

function connectRoom() {
  if (subscription) {
    db.removeChannel(subscription);
  }

  subscription = db
    .channel("room-" + roomId)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "rooms",
        filter: "id=eq." + roomId
      },
      payload => {
        if (payload.new) {
          room = payload.new;
          render();
        }
      }
    )
    .subscribe();

  refreshRoom();
}

async function refreshRoom() {
  const { data, error } = await db
    .from("rooms")
    .select("*")
    .eq("id", roomId)
    .single();

  if (error) {
    console.error(error);
    return;
  }

  room = data;
  render();
}

// 6. BAZAGA SAQLASH

async function saveState(state) {
  const { data, error } = await db
    .from("rooms")
    .update({ state })
    .eq("id", roomId)
    .select()
    .single();

  if (error) throw error;

  room = data;
  render();
}

// 7. LOBBY

function renderLobby() {
  showScreen("lobby");

  $("displayCode").textContent = room.code;
  const state = room.state;

  $("playerList").innerHTML = state.players.map((p, i) => `
    <div class="player-item">
      <span>👤 ${escapeHTML(p.name)}</span>
      <span class="host-tag">
        ${i === 0 ? "HOST ★" : "READY ✓"}
      </span>
    </div>
  `).join("");

  const isHost = state.players[0].id === myId;

  $("startButton").classList.toggle(
    "hidden",
    !isHost || state.players.length < 2
  );

  $("lobbyMessage").textContent =
    state.players.length < 2
      ? "Kamida 2 nafar o‘yinchi kerak."
      : "O‘yin boshlashga tayyor!";
}

// 8. O'YINNI BOSHLASH

async function startGame() {
  if (!room || room.state.players[0].id !== myId) return;

  const state = structuredClone(room.state);

  if (state.players.length < 2) return;

  state.status = "playing";
  state.current = 0;
  state.message = "O‘yin boshlandi!";

  try {
    await saveState(state);
  } catch (error) {
    alert(error.message);
  }
}

// 9. ASOSIY RENDER

function render() {
  if (!room) return;

  const state = room.state;

  if (state.status === "waiting") {
    renderLobby();
    return;
  }

  if (state.status !== "playing") return;

  showScreen("game");

  $("gameCode").textContent = room.code;

  const me = state.players.find(p => p.id === myId);

  if (!me) {
    $("gameMessage").textContent = "Siz bu xonada emassiz.";
    return;
  }

  const currentPlayer = state.players[state.current];

  $("turnText").textContent =
    currentPlayer.id === myId
      ? "SIZNING NAVBATINGIZ!"
      : currentPlayer.name + " o‘ynamoqda";

  $("gameMessage").textContent = state.message || "";

  $("cardCount").textContent = me.hand.length + " ta karta";

  $("opponents").innerHTML = state.players
    .filter(p => p.id !== myId)
    .map(p => `
      <div class="opponent ${
        p.id === currentPlayer.id ? "active" : ""
      }">
        <b>👤 ${escapeHTML(p.name)}</b>
        <br><br>
        <small>🂠 ${p.hand.length} ta karta</small>
      </div>
    `).join("");

  const topCard = state.discard[state.discard.length - 1];

  $("discardCard").innerHTML =
    cardHTML(topCard, false);

  $("gameColor").className =
    "color-indicator " + state.activeColor;

  $("myHand").innerHTML = me.hand.map((card, index) => {
    const playable = isPlayable(card, state);

    return `
      <button
        class="hand-card ${card.c}"
        ${playable && currentPlayer.id === myId ? "" : "disabled"}
        onclick="playCard(${index})"
      >
        ${cardLabel(card.v)}
      </button>
    `;
  }).join("");

  if (state.winner) {
    $("winnerName").textContent = state.winner;
    $("winnerModal").classList.remove("hidden");
  }
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function cardLabel(value) {
  const labels = {
    skip: "⊘",
    reverse: "⇄",
    draw2: "+2",
    wild: "W",
    draw4: "+4"
  };
  return labels[value] || value;
}

function cardHTML(card) {
  return `
    <div class="uno-card ${card.c}">
      ${cardLabel(card.v)}
    </div>
  `;
}

// 10. KARTA MOSLIGI

function isPlayable(card, state) {
  const top = state.discard[state.discard.length - 1];

  return (
    card.c === "wild" ||
    card.c === state.activeColor ||
    card.v === top.v
  );
}

// 11. NAVBATNI O'ZGARTIRISH

function nextTurn(state, skip = false) {
  const count = state.players.length;

  state.current = (
    state.current +
    state.direction * (skip ? 2 : 1) +
    count * 2
  ) % count;
}

// 12. KARTA O'YNASH

async function playCard(index) {
  if (busy || !room) return;

  const state = structuredClone(room.state);

  if (state.status !== "playing") return;

  if (state.players[state.current].id !== myId) return;

  const player = state.players[state.current];
  const card = player.hand[index];

  if (!card || !isPlayable(card, state)) return;

  if (card.c === "wild") {
    pendingCard = index;
    $("colorModal").classList.remove("hidden");
    return;
  }

  await applyCard(index, null);
}

async function chooseColor(color) {
  $("colorModal").classList.add("hidden");

  if (pendingCard === null) return;

  const index = pendingCard;
  pendingCard = null;

  await applyCard(index, color);
}

async function applyCard(index, chosenColor) {
  if (busy) return;

  busy = true;

  try {
    const { data, error } = await db
      .from("rooms")
      .select("*")
      .eq("id", roomId)
      .single();

    if (error) throw error;

    const state = structuredClone(data.state);

    if (state.status !== "playing") return;
    if (state.players[state.current].id !== myId) return;

    const player = state.players[state.current];
    const card = player.hand[index];

    if (!card || !isPlayable(card, state)) return;

    player.hand.splice(index, 1);

    state.discard.push(card);
    player.saidUno = false;

    state.activeColor =
      card.c === "wild" ? chosenColor : card.c;

    let skip = false;

    if (card.v === "reverse") {
      state.direction *= -1;

      if (state.players.length === 2) {
        skip = true;
      }
    }

    if (card.v === "skip") {
      skip = true;
    }

    if (card.v === "draw2" || card.v === "draw4") {
      const amount = card.v === "draw2" ? 2 : 4;

      const nextIndex = (
        state.current + state.direction + state.players.length
      ) % state.players.length;

      drawForPlayer(state, nextIndex, amount);
      skip = true;
    }

    if (player.hand.length === 0) {
      state.status = "finished";
      state.winner = player.name;
      state.message = player.name + " g‘olib bo‘ldi!";
    } else {
      nextTurn(state, skip);

      state.message =
        player.name + " " + cardLabel(card.v) + " kartasini tashladi.";
    }

    const { error: updateError } = await db
      .from("rooms")
      .update({ state })
      .eq("id", roomId);

    if (updateError) throw updateError;

    await refreshRoom();

  } catch (error) {
    console.error(error);
    alert("Karta tashlashda xato: " + error.message);
  } finally {
    busy = false;
  }
}

// 13. KARTA OLISH

function drawForPlayer(state, playerIndex, amount) {
  for (let i = 0; i < amount; i++) {
    if (state.deck.length === 0) {
      refillDeck(state);
    }

    if (state.deck.length === 0) break;

    state.players[playerIndex].hand.push(state.deck.pop());
  }
}

function refillDeck(state) {
  if (state.discard.length <= 1) return;

  const top = state.discard.pop();

  state.deck = shuffle(state.discard);
  state.discard = [top];
}

async function drawCard() {
  if (busy || !room) return;

  busy = true;

  try {
    const { data, error } = await db
      .from("rooms")
      .select("*")
      .eq("id", roomId)
      .single();

    if (error) throw error;

    const state = structuredClone(data.state);

    if (state.status !== "playing") return;
    if (state.players[state.current].id !== myId) return;

    drawForPlayer(state, state.current, 1);

    const playerName = state.players[state.current].name;

    nextTurn(state);

    state.message = playerName + " bitta karta oldi.";

    const { error: updateError } = await db
      .from("rooms")
      .update({ state })
      .eq("id", roomId);

    if (updateError) throw updateError;

    await refreshRoom();

  } catch (error) {
    alert(error.message);
  } finally {
    busy = false;
  }
}

// 14. UNO TUGMASI

async function sayUno() {
  if (busy || !room) return;

  const state = structuredClone(room.state);

  const player = state.players.find(p => p.id === myId);

  if (!player || player.hand.length !== 1) {
    $("gameMessage").textContent =
      "UNO faqat bitta kartangiz qolganda aytiladi!";
    return;
  }

  player.saidUno = true;
  state.message = player.name + " UNO! dedi.";

  try {
    await saveState(state);
  } catch (error) {
    alert(error.message);
  }
}

// 15. KODNI NUSXALASH

async function copyCode() {
  try {
    await navigator.clipboard.writeText(room.code);
    $("lobbyMessage").textContent = "Kod nusxalandi!";
  } catch {
    $("lobbyMessage").textContent = "Xona kodi: " + room.code;
  }
}

// 16. XONADAN CHIQISH

async function leaveRoom() {
  if (subscription) {
    await db.removeChannel(subscription);
    subscription = null;
  }

  room = null;
  roomId = null;
  pendingCard = null;
  busy = false;

  $("winnerModal").classList.add("hidden");
  $("colorModal").classList.add("hidden");

  showScreen("home");
}

// BOSHLANISH

showScreen("home");


async function startGame() {
  if (!room || room.state.players[0].id !== myId) return;

  if (room.state.players.length < 2) return;

  const state = structuredClone(room.state);
  const deck = createDeck();

  state.players.forEach(player => {
    player.hand = deck.splice(0, 7);
    player.saidUno = false;
  });

  let first = deck.pop();

  while (first.v === "wild" || first.v === "draw4") {
    deck.unshift(first);
    first = deck.pop();
  }

  state.deck = deck;
  state.discard = [first];
  state.current = 0;
  state.direction = 1;
  state.activeColor = first.c;
  state.status = "playing";
  state.winner = null;
  state.message = "O‘yin boshlandi! Omad!";

  try {
    await saveState(state);
  } catch (error) {
    alert(error.message);
  }
}

