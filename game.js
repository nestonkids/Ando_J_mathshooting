const SPEED = 6;
const JUMP_VELOCITY = 11;
const GRAVITY = 30;
const BULLET_SPEED = 9;
const PLAYER_BULLET_SPEED = 40;
let bossHp = 500; // 難易度で変わる
const BOSS_STEP = 100; // このダメージごとに問題が変わる
const BOSS_SHOT_INTERVAL = 1.2;
const BOSS_CHARGE_INTERVAL = 7; // 突進の間隔
const BOSS_WINDUP = 1; // 突進前の予備動作(赤く点滅)
const BOSS_CHARGE_MAX_TIME = 5; // 壁にぶつからなくても、これで止まる(保険)
const BOSS_STUN_TIME = 1.5;
const BOSS_CHARGE_SPEED = 30; // 元の20の1.5倍
const BOSS_RAIN_INTERVAL = 5; // 降ってくる攻撃の間隔
const BEAM_LOCK_TIME = 0.3; // ビーム発射の何秒前にねらいが固定されるか(この間に横へ逃げればよけられる)
const BEAM_FIRE_TIME = 0.35; // ビーム発射後、表示が消えるまで
const RAIN_WARN = 1.2; // 落ちてくるまでの警告時間
const RAIN_RADIUS = 1.6;
const ENEMY_SHOT_INTERVAL = 2.5;
const ENEMY_SHOT_RANGE = 25;
const ENEMY_PATROL_RADIUS = 3;
const ENEMY_PATROL_SPEED = 0.6;
const INVINCIBLE_TIME = 1.5;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xaee2ff);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0x999999, 1.0);
scene.add(hemiLight);
const sun = new THREE.DirectionalLight(0xffffff, 0.9);
sun.position.set(5, 10, 5);
sun.castShadow = true;
sun.shadow.camera.left = -30;
sun.shadow.camera.right = 30;
sun.shadow.camera.top = 30;
sun.shadow.camera.bottom = -30;
scene.add(sun);

// 地面
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({ color: 0x7fbf6a })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(200, 100, 0x447744, 0x66a055);
scene.add(grid);

// 当たり判定のない飾り(車のタイヤ、駐車場の線、いかだの丸太など)
const decorations = [];
function addDecoration(geometry, color, x, y, z) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  scene.add(mesh);
  decorations.push(mesh);
  return mesh;
}

// 車を1台置く(車体と屋根は当たり判定あり、タイヤは飾り)
function addCar(x, z, color) {
  addSolid(x, z, 2.4, 1.1, 4.6, color);
  addSolid(x, z + 0.3, 2.1, 2, 2.4, 0x334455);
  addDecoration(new THREE.BoxGeometry(2.15, 0.15, 2.45), color, x, 2.05, z + 0.3);
  const wheel = new THREE.CylinderGeometry(0.45, 0.45, 0.3, 16);
  for (const dx of [-1.25, 1.25]) {
    for (const dz of [-1.5, 1.5]) {
      addDecoration(wheel, 0x222222, x + dx, 0.45, z + dz).rotation.z = Math.PI / 2;
    }
  }
}

// 当たり判定のある障害物(壁・箱)。中心(x,z)、底面y=0、大きさ(w,h,d)
const solids = [];
function addSolid(x, z, w, h, d, color, boundary = false, visible = true) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color })
  );
  mesh.position.set(x, h / 2, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.visible = visible;
  scene.add(mesh);
  const solid = {
    minX: x - w / 2, maxX: x + w / 2,
    minY: 0, maxY: h,
    minZ: z - d / 2, maxZ: z + d / 2,
    boundary, mesh,
  };
  solids.push(solid);
  return { mesh, solid };
}

// 前のステージの壁・柱などを片づける(ボスが突進で貫通しても、外周の壁だけは止める)
function clearMap() {
  for (const s of solids) scene.remove(s.mesh);
  solids.length = 0;
  for (const d of decorations) scene.remove(d);
  decorations.length = 0;
}

const WALL_T = 1;
const WALL_H = 4;
// 全ステージ共通の広さ(中心から外周の壁までの長さ)
const FIELD_SIZE = 30;
let FIELD_X = FIELD_SIZE;
let FIELD_Z = FIELD_SIZE;

// 敵・銃・ハートを置く場所(全ステージ共通。障害物と重なる場合は自動で少しずらす)
const ENEMY_SPOTS = [
  [-5, -6], [4, -7], [15, -5], [-15, 5], [6, 15],
  [-20, -18], [20, 15], [-10, 22], [22, -22], [-24, 10],
];
const GUN_SPOTS = [
  [-2, 4], [8, 3], [-12, -6], [12, 8], [-8, 14], [18, -12],
  [-20, -15], [0, -20], [14, 20], [-18, 18], [24, 0], [-26, -5],
];
const HEAL_SPOTS = [[-6, 0], [16, -18], [-22, 20], [26, 12], [0, -12]];

// ステージごとの違いは障害物だけ(空・地面・照明・広さはどれも同じ)
const STAGES = [
  { // 1: 野外
    title: "ステージ1",
    cowBoss: true,
    build() {
      addSolid(-8, -10, 12, 3, 1, 0xcc9966);
      addSolid(10, -14, 1, 3, 14, 0xcc9966);
      addSolid(0, 8, 8, 2, 1, 0xcc9966);
      addSolid(-20, -6, 1, 3, 10, 0xcc9966);
      addSolid(20, 5, 10, 3, 1, 0xcc9966);
      addSolid(-14, 12, 1, 3, 8, 0xcc9966);
      addSolid(14, 0, 6, 2.5, 1, 0xcc9966);
      addSolid(-4, -18, 8, 3, 1, 0xcc9966);
      addSolid(22, -10, 1, 3, 8, 0xcc9966);

      for (const [x, z] of [[6, 4], [-8, 4], [-16, -12], [8, -4], [-10, -24], [18, 22], [-24, 0], [4, -24]]) {
        addSolid(x, z, 2, 3, 2, 0xbbaa99);
      }
    },
  },
  { // 2: 駐車場
    title: "ステージ2 駐車場",
    ufoBoss: true,
    bossRadius: 3, bossFlying: true, bossAttack: "beam",
    groundColor: 0x777a80,
    build() {
      const colors = [0xdd4444, 0x3377dd, 0xeecc33, 0xffffff, 0x44aa66];
      let n = 0;
      for (const z of [-20, -9, 9, 22]) {
        // 白い線で区切った駐車スペース。ところどころに車がとまっている
        for (let x = -22; x <= 22; x += 4.4) {
          addDecoration(new THREE.BoxGeometry(0.15, 0.02, 5.5), 0xffffff, x, 0.02, z);
        }
        for (const x of [-19.8, -11, -2.2, 6.6, 15.4]) {
          const shift = z > 0 ? 4.4 : 0;
          addCar(x + shift, z, colors[n++ % colors.length]);
        }
      }
    },
  },  { // 3: 都会の町
    title: "ステージ3 都会の町",
    slimeBoss: true,
    build() {
      const buildings = [
        [-14, -14, 8, 10, 8, 0x99aabb],
        [14, -14, 8, 14, 8, 0xaabbcc],
        [-14, 14, 8, 8, 8, 0x8899bb],
        [14, 14, 8, 12, 8, 0x99aabb],
        [-22, 0, 6, 9, 10, 0xaabbcc],
        [22, 0, 6, 11, 10, 0x8899bb],
        [0, -22, 10, 7, 6, 0x99aabb],
        [0, 22, 10, 13, 6, 0xaabbcc],
      ];
      for (const [x, z, w, h, d, color] of buildings) addSolid(x, z, w, h, d, color);
    },
  },
  { // 4: 海にうかぶ大きないかだ
    title: "ステージ4 海のいかだ",
    octopusBoss: true,
    bossRadius: 3,
    groundColor: 0x2288cc, // いかだの外は海
    sea: true,
    build() {
      // いかだの丸太(足元の飾り)
      const log = new THREE.BoxGeometry(1.85, 0.2, FIELD_Z * 2);
      for (let i = 0; i < 30; i++) {
        addDecoration(log, i % 2 ? 0xb98552 : 0xa87442, -FIELD_X + 1 + i * 2, -0.07, 0);
      }
      // 積み荷の木箱
      for (const [x, z] of [[-12, -12], [12, -12], [-12, 12], [12, 12], [0, -20], [-20, 2], [20, -2]]) {
        addSolid(x, z, 3, 1.5, 3, 0xcc9955);
      }
      // 帆柱と帆
      addSolid(0, -8, 1, 8, 1, 0x775533);
      addDecoration(new THREE.BoxGeometry(7, 4, 0.15), 0xfff8e8, 0, 5.5, -7.4);
    },
  },  { // 5: ラスボスのお城
    title: "ステージ5 ラスボスのお城",
    dragonBoss: true,
    // 赤い夕やけと炎の雰囲気(空・地面・外の壁の色)
    skyColor: 0xee6633,
    groundColor: 0x5a3328,
    wallColor: 0x7a3b30,
    build() {
      // 大広間の柱(左右対称)
      for (const x of [-16, -8, 8, 16]) {
        for (const z of [-10, 10]) {
          addSolid(x, z, 2, 5, 2, 0x995544);
        }
      }
      // 側室の壁
      addSolid(-20, 0, 1, 4, 10, 0x883f33);
      addSolid(20, 0, 1, 4, 10, 0x883f33);
    },
  },
];

// 指定した場所が障害物に重なっていたら、近くの空いている場所を返す
function findFreeSpot([x, z]) {
  const margin = 1;
  const isFree = (px, pz) =>
    Math.abs(px) < FIELD_X - 2 && Math.abs(pz) < FIELD_Z - 2 &&
    !solids.some((s) =>
      px > s.minX - margin && px < s.maxX + margin &&
      pz > s.minZ - margin && pz < s.maxZ + margin
    );
  for (let dist = 0; dist <= 10; dist++) {
    for (let i = 0; i < 8; i++) {
      const px = x + Math.round(Math.cos((i * Math.PI) / 4)) * dist;
      const pz = z + Math.round(Math.sin((i * Math.PI) / 4)) * dist;
      if (isFree(px, pz)) return [px, pz];
    }
  }
  return [x, z];
}

// ステージのマップを作り直す(外周の壁と障害物を置き、敵と銃とハートの場所を決める)
function buildStageMap(idx) {
  clearMap();
  const st = STAGES[idx];
  const wallH = st.sea ? 10 : WALL_H;
  const show = !st.sea;
  const wallColor = st.wallColor || 0xbbbbbb;
  scene.background.setHex(st.skyColor || 0xaee2ff);
  addSolid(0, -FIELD_Z, FIELD_X * 2 + WALL_T, wallH, WALL_T, wallColor, true, show);
  addSolid(0, FIELD_Z, FIELD_X * 2 + WALL_T, wallH, WALL_T, wallColor, true, show);
  addSolid(-FIELD_X, 0, WALL_T, wallH, FIELD_Z * 2 + WALL_T, wallColor, true, show);
  addSolid(FIELD_X, 0, WALL_T, wallH, FIELD_Z * 2 + WALL_T, wallColor, true, show);
  // 地面の色とマス目(指定がないステージは草の色)
  ground.material.color.setHex(st.groundColor || 0x7fbf6a);
  ground.position.y = st.sea ? -0.15 : 0;
  grid.visible = !st.groundColor;
  STAGES[idx].build();
  enemySpots = ENEMY_SPOTS.map(findFreeSpot);
  gunSpots = GUN_SPOTS.map(findFreeSpot);
  healSpots = HEAL_SPOTS.map(findFreeSpot);
}

// 敵(頭の上に1~10の掛け算を表示。正解すると倒れる)
const ENEMY_H = 1.6;
const enemies = [];

function makeLabel(text) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(0, 0, 0, 0.7)";
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = "#fff";
  g.font = "bold 64px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 128, 64);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: true })
  );
  sprite.scale.set(2.4, 1.2, 1);
  return sprite;
}

// 体力バー(敵の頭の上)
function makeHpBar() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 32;
  const tex = new THREE.CanvasTexture(c);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true }));
  sprite.scale.set(2.4, 0.3, 1);
  return { sprite, c, tex };
}

function drawHpBar(en) {
  const g = en.bar.c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, 256, 32);
  g.fillStyle = "#3c3";
  g.fillRect(4, 4, 248 * Math.max(0, en.hp) / en.maxHp, 24);
  en.bar.tex.needsUpdate = true;
}

// 出題する計算の種類(スタート画面で選ぶ)。答えはいつも1以上の整数
let operators = ["×"];

function randomProblem() {
  const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const op = operators[rand(0, operators.length - 1)];
  const a = rand(1, 10);
  const b = rand(1, 10);
  if (op === "＋") return { text: `${a} ＋ ${b}`, answer: a + b };
  if (op === "－") {
    const big = rand(2, 20);
    const small = rand(1, big - 1);
    return { text: `${big} － ${small}`, answer: big - small };
  }
  if (op === "÷") return { text: `${a * b} ÷ ${a}`, answer: b };
  return { text: `${a} × ${b}`, answer: a * b };
}

// ふつうの敵の見た目をステージごとに変える(前は +z 向き。四角い箱は消して、部品を貼りつける)
// 1:豚 2:宇宙人 3:スライム 4:いか 5:ゴブリン
function decorateEnemy(en) {
  const kind = ["pig", "alien", "slime", "squid", "goblin"][Math.min(stage, 5) - 1] || "pig";
  if (kind === "slime") {
    makeSlime(en);
    return;
  }
  en.mesh.material.visible = false; // 当たり判定用の箱は見えなくする
  // 部品を追加する(y は地面からの高さで指定する。敵の中心は高さ0.8)
  const part = (geo, color, x, y, z, rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color }));
    m.position.set(x, y - en.h / 2, z);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = true;
    en.mesh.add(m);
    return m;
  };
  const ball = (r, sx = 1, sy = 1, sz = 1) => {
    const g = new THREE.SphereGeometry(r, 14, 10);
    g.scale(sx, sy, sz);
    return g;
  };

  if (kind === "pig") {
    const PINK = 0xffaabb, DARK = 0xee7799;
    part(ball(0.5, 1, 0.85, 1.25), PINK, 0, 0.7, -0.05);             // 体
    part(ball(0.4), PINK, 0, 1.05, 0.4);                              // 頭
    part(new THREE.CylinderGeometry(0.2, 0.2, 0.15, 12), DARK, 0, 1.0, 0.78, [Math.PI / 2, 0, 0]); // はな
    for (const s of [-1, 1]) {
      part(ball(0.035), 0x442222, s * 0.07, 1.0, 0.86);               // はなの穴
      part(ball(0.05), 0x111111, s * 0.17, 1.15, 0.74);               // 目
      part(new THREE.ConeGeometry(0.13, 0.25, 6), DARK, s * 0.26, 1.42, 0.35, [0, 0, -s * 0.4]); // 耳
      for (const zz of [-0.35, 0.3]) {
        part(new THREE.BoxGeometry(0.17, 0.3, 0.17), DARK, s * 0.27, 0.15, zz); // 足
      }
    }
    part(new THREE.TorusGeometry(0.08, 0.025, 6, 10), DARK, 0, 0.8, -0.7); // しっぽ
  } else if (kind === "alien") {
    const GREEN = 0x77dd77;
    part(ball(0.4, 1, 1.25, 1), GREEN, 0, 1.15, 0);                   // 大きな頭
    part(new THREE.ConeGeometry(0.22, 0.65, 10), 0x55aa55, 0, 0.5, 0, [Math.PI, 0, 0]); // 細い体
    for (const s of [-1, 1]) {
      part(ball(0.13, 1, 1.6, 0.6), 0x111122, s * 0.2, 1.2, 0.33, [0, 0, -s * 0.5]); // 大きな黒い目
      part(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 6), GREEN, s * 0.3, 0.55, 0.05, [0, 0, s * 0.3]); // うで
      part(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 6), GREEN, s * 0.1, 0.12, 0); // 足
    }
    part(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 5), GREEN, 0, 1.78, 0); // アンテナ
    part(ball(0.06), 0xffee44, 0, 1.95, 0);
  } else if (kind === "squid") {
    const PINK = 0xffa090;
    part(new THREE.ConeGeometry(0.38, 1.1, 14), PINK, 0, 1.0, 0);     // 三角の胴(先が上)
    part(ball(0.34, 1, 0.8, 1), PINK, 0, 0.55, 0.05);                  // 頭
    for (const s of [-1, 1]) {
      part(ball(0.13), 0xffffff, s * 0.27, 0.65, 0.2);                 // 目
      part(ball(0.06), 0x111111, s * 0.27, 0.65, 0.31);
      part(new THREE.BoxGeometry(0.4, 0.04, 0.3), 0xff7766, s * 0.4, 1.3, 0, [0, 0, s * 0.5]); // ひれ
    }
    for (let i = 0; i < 8; i++) {                                      // 足(10本のうち8本)
      const a = (Math.PI * 2 * i) / 8;
      part(new THREE.CylinderGeometry(0.05, 0.03, 0.55, 6), 0xff7766, Math.cos(a) * 0.22, 0.2, Math.sin(a) * 0.22);
    }
  } else {
    const SKIN = 0x5a9a3a;
    part(new THREE.BoxGeometry(0.5, 0.55, 0.35), 0x7a5230, 0, 0.75, 0);   // 茶色い服
    part(ball(0.3), SKIN, 0, 1.2, 0);                                       // 頭
    part(ball(0.07, 1, 1, 1.3), 0xdd6644, 0, 1.15, 0.3);                    // はな
    part(new THREE.BoxGeometry(0.2, 0.04, 0.04), 0x222222, 0, 1.06, 0.28);  // 口
    for (const s of [-1, 1]) {
      part(new THREE.ConeGeometry(0.1, 0.5, 8), SKIN, s * 0.38, 1.28, 0, [0, 0, -s * (Math.PI / 2 - 0.4)]); // とがった耳
      part(ball(0.06), 0xffee00, s * 0.12, 1.27, 0.25);                     // 黄色い目
      part(new THREE.BoxGeometry(0.12, 0.45, 0.12), SKIN, s * 0.34, 0.75, 0); // うで
      part(new THREE.BoxGeometry(0.15, 0.4, 0.15), SKIN, s * 0.13, 0.2, 0);   // 足
    }
    part(new THREE.CylinderGeometry(0.05, 0.09, 0.6, 8), 0x8b5a2b, 0.36, 0.7, 0.2, [0.6, 0, 0]); // こんぼう
  }
}

function addEnemy(x, z, boss = false, bossOpts = {}) {
  const { radius: bossRadius = 5, flying: bossFlying = false, attack: bossAttack = "charge", noLook = false } = bossOpts;
  const problem = randomProblem();
  // ボスは大きくて、体力500・動き回る範囲も広い
  const s = boss ? 1.5 : 1;
  const w = boss ? 2.4 : 1.2;
  const h = boss ? 3.2 : ENEMY_H;
  const baseY = boss && bossFlying ? 1.8 : 0; // 空を飛ぶボスは地面から浮かせる
  // 敵は動くので壁・箱の当たり判定には入れない
  const { mesh, solid } = addSolid(x, z, w, h, w, boss ? 0x7722aa : 0xcc3333);
  solids.splice(solids.indexOf(solid), 1);
  if (baseY) mesh.position.y = baseY + h / 2;
  const label = makeLabel(problem.text);
  label.scale.set(2.4 * s, 1.2 * s, 1);
  label.position.set(x, baseY + h + s, z);
  scene.add(label);
  const bar = makeHpBar();
  bar.sprite.scale.set(2.4 * s, 0.3 * s, 1);
  scene.add(bar.sprite);
  // 体力は答えの数字と同じ(答えが大きいほどタフ)
  const hp = boss ? bossHp : problem.answer;
  const en = {
    mesh, label, bar, answer: problem.answer, hp, maxHp: hp, alive: true, fall: 0,
    w, h, s, boss, stage: 0, baseY, attackType: bossAttack,
    homeX: x, homeZ: z,
    radius: boss ? bossRadius : ENEMY_PATROL_RADIUS,
    shotInterval: boss ? BOSS_SHOT_INTERVAL : ENEMY_SHOT_INTERVAL,
    phase: Math.random() * Math.PI * 2,
    mode: "patrol", modeTime: 0, dashDir: new THREE.Vector3(),
    chargeTimer: BOSS_CHARGE_INTERVAL, rainTimer: 3,
  };
  en.shotTimer = 1 + Math.random() * en.shotInterval;
  enemies.push(en);
  drawHpBar(en);
  if (!boss && !noLook) decorateEnemy(en);
  return en;
}

// 弾
const bullets = [];
const bulletGeo = new THREE.SphereGeometry(0.2, 8, 8);
const bulletMat = new THREE.MeshBasicMaterial({ color: 0xffdd00 });

// ビーム攻撃(ねらいの赤い線・発射したビーム)の見た目
const beamGeo = new THREE.BoxGeometry(1, 1, 1);
function makeBeamMesh(color, opacity) {
  const mesh = new THREE.Mesh(
    beamGeo,
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity })
  );
  mesh.visible = false;
  scene.add(mesh);
  return mesh;
}
function aimBeamMesh(mesh, from, to, thickness) {
  const dist = Math.max(0.01, from.distanceTo(to));
  mesh.position.copy(from).lerp(to, 0.5);
  mesh.scale.set(thickness, thickness, dist);
  mesh.lookAt(to);
}

function shoot(from, to) {
  const mesh = new THREE.Mesh(bulletGeo, bulletMat);
  mesh.position.copy(from);
  scene.add(mesh);
  const vel = to.clone().sub(from).normalize().multiplyScalar(BULLET_SPEED);
  bullets.push({ mesh, vel, life: 6 });
}

// ハート
let hearts = 3;
let maxHearts = 3;
let invincible = 0;
let gameOver = false;
let started = false;
let paused = false;

// スタート画面: ボタン(またはEnter)でゲーム開始。そのままマウス操作に入る
const startEl = document.getElementById("start");
function startGame(difficulty) {
  if (started) return;
  // えらんだ計算の種類(「すべて」なら4種類全部)
  const checked = [...document.querySelectorAll("#ops input[value]:checked")].map((el) => el.value);
  operators = checked.length ? checked : ["×"];
  // 選んだ計算の種類をブラウザに保存して、次も同じ状態にする
  localStorage.setItem("selectedOperators", JSON.stringify(operators));
  started = true;
  setupGame(difficulty);
  startEl.style.display = "none";
  renderer.domElement.requestPointerLock();
}
// 「すべて」を押すと4種類ぜんぶ選ぶ/外す。個別に外すと「すべて」も外れる
const opBoxes = [...document.querySelectorAll("#ops input[value]")];
const opsAll = document.getElementById("opsAll");
opsAll.addEventListener("change", () => {
  opBoxes.forEach((el) => (el.checked = opsAll.checked));
});
opBoxes.forEach((el) => {
  el.addEventListener("change", () => {
    opsAll.checked = opBoxes.every((b) => b.checked);
  });
});

// 前に選んだ計算の種類があれば、最初からチェックしておく
const savedOperators = JSON.parse(localStorage.getItem("selectedOperators") || "null");
if (savedOperators) {
  opBoxes.forEach((el) => (el.checked = savedOperators.includes(el.value)));
  opsAll.checked = opBoxes.every((b) => b.checked);
}

// 一回クリアしたことがあれば、超！激むずのボタンを出す
const CLEARED_KEY = "mathShootingCleared"; // クリアしたことをブラウザに覚えておく名前
if (localStorage.getItem(CLEARED_KEY)) {
  document.getElementById("extremeBtn").style.display = "";
}

document.querySelectorAll("[data-diff]").forEach((btn) => {
  btn.addEventListener("click", () => startGame(btn.dataset.diff));
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Enter") startGame("normal");
});
const heartsEl = document.getElementById("hearts");
function drawHearts() {
  heartsEl.textContent = "❤".repeat(hearts) + "♡".repeat(maxHearts - hearts);
}
drawHearts();
document.getElementById("retry").addEventListener("click", () => retryStage());
document.getElementById("restart").addEventListener("click", () => location.reload());
document.getElementById("clearRestart").addEventListener("click", () => location.reload());

const HEAL_AMOUNT = 5; // まちがった銃で撃ったときの、敵の回復量
const BOSS_POINTS = 1;

// ポイントで強くなる(一時停止中に、キー 1:体力 2:攻撃力 3:足の速さ、またはボタンで)
let playerDamage = 5;
let moveSpeed = SPEED;
let points = 0;
let stage = 1;
const upgrades = [
  { key: "1", name: "体力", level: 0, max: 5,
    apply() { maxHearts++; hearts++; drawHearts(); },
    info: () => `ハート最大${maxHearts}個` },
  { key: "2", name: "攻撃力", level: 0, max: 10,
    apply() { playerDamage += 5; },
    info: () => `1発${playerDamage}ダメージ` },
  { key: "3", name: "足の速さ", level: 0, max: 5,
    apply() { moveSpeed += 1; },
    info: () => `速さ${moveSpeed}` },
];
const upgradeCost = (u) => 2 + u.level;

function buyUpgrade(key) {
  const u = upgrades.find((x) => x.key === key);
  if (!u) return;
  if (u.level >= u.max) {
    msg.textContent = `${u.name}はもう最大!`;
  } else if (points < upgradeCost(u)) {
    msg.textContent = `ポイントが足りない(${upgradeCost(u)}pt必要)`;
  } else {
    points -= upgradeCost(u);
    u.level++;
    u.apply();
    msg.textContent = `${u.name}アップ! ${u.info()}`;
  }
  renderUpgrades();
}

function renderUpgrades() {
  document.getElementById("upgrades").innerHTML =
    `<div>ステージ ${stage}/${MAX_STAGE}</div><div>ポイント: ${points}</div><div>Pキーで一時停止/強化</div>`;

  const rows = upgrades.map((u) => {
    const maxed = u.level >= u.max;
    const cost = maxed ? "MAX" : `${upgradeCost(u)}pt`;
    const disabled = maxed || points < upgradeCost(u);
    return `<div class="upgrade-row">
      <span>[${u.key}] ${u.name} Lv${u.level} (${u.info()})</span>
      <button type="button" data-upgrade="${u.key}" ${disabled ? "disabled" : ""}>${cost}で強化</button>
    </div>`;
  });
  document.getElementById("pauseUpgrades").innerHTML =
    `<div>ポイント: ${points}</div>${rows.join("")}`;
}

document.getElementById("pauseUpgrades").addEventListener("click", (e) => {
  const key = e.target.dataset.upgrade;
  if (key) buyUpgrade(key);
});

window.addEventListener("keydown", (e) => {
  if (!started || gameOver || !paused) return;
  buyUpgrade(e.key);
});

// 一時停止: Pキー、またはマウスロックが外れた(Escなど)ときに自動で入る
function openPause() {
  if (!started || gameOver || paused) return;
  paused = true;
  if (tutorial) tutorial.paused = true;
  if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
  resetKeys();
  renderUpgrades();
  document.getElementById("pause").style.display = "flex";
}

function closePause() {
  if (!paused) return;
  paused = false;
  document.getElementById("pause").style.display = "none";
  renderer.domElement.requestPointerLock();
}

window.addEventListener("keydown", (e) => {
  if (!started || gameOver) return;
  if (e.key === "p" || e.key === "P") {
    if (paused) closePause();
    else openPause();
  }
});

document.getElementById("resume").addEventListener("click", closePause);

// プレイヤーがダメージを受ける(ハートが1つ減る。しばらくは無敵)
function damagePlayer() {
  if (invincible > 0 || gameOver) return;
  hearts--;
  invincible = INVINCIBLE_TIME;
  drawHearts();
  if (hearts <= 0) {
    gameOver = true;
    document.exitPointerLock();
    document.getElementById("gameover").style.display = "flex";
  }
}

// ボスの「上から降ってくる攻撃」(警告の赤い円 → 岩が落ちてくる)
const hazards = [];


// プレイヤー
const PLAYER_W = 0.8;
const PLAYER_H = 1.2;
const player = new THREE.Mesh(
  new THREE.BoxGeometry(PLAYER_W, PLAYER_H, PLAYER_W),
  new THREE.MeshStandardMaterial({ color: 0xe66633 })
);
player.castShadow = true;
player.position.y = PLAYER_H / 2;
scene.add(player);

// 手に持つ銃(答えを入力すると現れる)
let loadedAnswer = null;
const playerBullets = [];
scene.add(camera);
const gun = new THREE.Group();
gun.add(new THREE.Mesh(
  new THREE.BoxGeometry(0.12, 0.14, 0.6),
  new THREE.MeshStandardMaterial({ color: 0x333344 })
));
const gunLabel = makeLabel("");
gunLabel.material.depthTest = false;
gunLabel.scale.set(0.2, 0.1, 1);
gunLabel.position.set(0, 0.12, 0);
gun.add(gunLabel);
gun.position.set(0.3, -0.25, -0.6);
gun.visible = false;
camera.add(gun);

// 一人称視点: 自分の体は見えない。マウスで見回す(クリックで操作開始、Escで解除)
player.visible = false;
const EYE_OFFSET = 0.4;

// 視点の切りかえ(Vキー / タブレットは視点ボタン)。false=一人称、true=三人称
let thirdPerson = false;
const THIRD_DISTANCE = 4.5; // 三人称のとき、プレイヤーの後ろに下がる距離
function toggleView() {
  thirdPerson = !thirdPerson;
  msg.textContent = thirdPerson ? "三人称視点" : "一人称視点";
}
window.addEventListener("keydown", (e) => {
  if (!started || gameOver || paused) return;
  if (e.key === "v" || e.key === "V") toggleView();
});

// マリオ風のキャラクター(赤い帽子・青いオーバーオール・ひげ)。足元が地面の高さ
const mario = new THREE.Group();
function addMarioPart(geometry, color, x, y, z) {
  const part = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
  part.position.set(x, y, z);
  part.castShadow = true;
  mario.add(part);
  return part;
}
(function buildMario() {
  const RED = 0xe52521, BLUE = 0x2a4fd6, SKIN = 0xffc8a0, BROWN = 0x6b3b1a, WHITE = 0xffffff, BLACK = 0x222222;
  // 体(前は -z 向き)
  addMarioPart(new THREE.BoxGeometry(0.6, 0.45, 0.4), BLUE, 0, 0.55, 0);        // オーバーオール
  addMarioPart(new THREE.BoxGeometry(0.6, 0.18, 0.4), RED, 0, 0.8, 0);          // 赤いシャツ(肩)
  addMarioPart(new THREE.BoxGeometry(0.5, 0.3, 0.34), BLUE, 0, 0.25, 0);        // ズボン
  for (const side of [-1, 1]) {
    addMarioPart(new THREE.BoxGeometry(0.24, 0.12, 0.38), BROWN, side * 0.14, 0.06, -0.04); // くつ
    addMarioPart(new THREE.BoxGeometry(0.16, 0.34, 0.18), RED, side * 0.38, 0.62, 0);        // うで
    addMarioPart(new THREE.SphereGeometry(0.11, 10, 10), WHITE, side * 0.38, 0.4, 0);        // 手ぶくろ
    addMarioPart(new THREE.SphereGeometry(0.035, 6, 6), BLACK, side * 0.1, 1.0, -0.25);      // 目
    addMarioPart(new THREE.BoxGeometry(0.1, 0.1, 0.05), 0xffdd33, side * 0.14, 0.7, -0.2);   // ボタン
  }
  // 頭・ぼうし・はな・ひげ
  addMarioPart(new THREE.SphereGeometry(0.27, 16, 12), SKIN, 0, 0.98, 0);
  addMarioPart(new THREE.BoxGeometry(0.56, 0.14, 0.56), RED, 0, 1.15, 0.02);
  addMarioPart(new THREE.BoxGeometry(0.5, 0.05, 0.28), RED, 0, 1.08, -0.3);
  addMarioPart(new THREE.SphereGeometry(0.07, 8, 8), SKIN, 0, 0.95, -0.28);
  addMarioPart(new THREE.BoxGeometry(0.34, 0.06, 0.06), BROWN, 0, 0.88, -0.25);
  mario.visible = false;
  scene.add(mario);
})();
const hitEl = document.getElementById("hit");
camera.rotation.order = "YXZ";
let yaw = 0;
let pitch = 0;

renderer.domElement.addEventListener("click", () => {
  renderer.domElement.requestPointerLock();
});
document.addEventListener("mousemove", (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.0025;
  pitch -= e.movementY * 0.0025;
  pitch = Math.max(-1.4, Math.min(1.4, pitch));
});

function overlapsPoint(q) {
  const p = player.position;
  const r = PLAYER_W / 2 + 0.2;
  return (
    Math.abs(q.x - p.x) < r &&
    Math.abs(q.y - p.y) < PLAYER_H / 2 + 0.2 &&
    Math.abs(q.z - p.z) < r
  );
}

// パトロール中の敵が壁や柱にめり込んだら、はみ出した分だけ押し出す(baseYは空を飛ぶ敵の浮いている高さ)
function pushOutOfSolids(pos, halfW, height, baseY = 0) {
  for (const s of solids) {
    const overlapX = Math.min(pos.x + halfW, s.maxX) - Math.max(pos.x - halfW, s.minX);
    const overlapY = Math.min(baseY + height, s.maxY) - Math.max(baseY, s.minY);
    const overlapZ = Math.min(pos.z + halfW, s.maxZ) - Math.max(pos.z - halfW, s.minZ);
    if (overlapX <= 0 || overlapY <= 0 || overlapZ <= 0) continue;
    if (overlapX <= overlapZ) {
      const center = (s.minX + s.maxX) / 2;
      pos.x += pos.x < center ? -overlapX : overlapX;
    } else {
      const center = (s.minZ + s.maxZ) / 2;
      pos.z += pos.z < center ? -overlapZ : overlapZ;
    }
  }
}

let vy = 0;
let onGround = true;
const keys = {};

window.addEventListener("keydown", (e) => {
  if (e.key.startsWith("Arrow") || e.key === " ") e.preventDefault();
  keys[e.key] = true;
});
window.addEventListener("keyup", (e) => {
  keys[e.key] = false;
});
// フォーカスが外れたり、マウスロックが解除されたときにkeyupが発生しないことがあるので、
// 押しっぱなし状態が残って勝手に動き続けないよう、ここでキー状態をリセットする
function resetKeys() {
  for (const k in keys) keys[k] = false;
}
window.addEventListener("blur", resetKeys);
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement !== renderer.domElement) {
    resetKeys();
    if (started && !gameOver) openPause();
  }
});
const msg = document.getElementById("msg");

// 地面に落ちている銃(答えが書いてある)。近づくと拾える
const groundGuns = [];

// 銃のまわりの青いオーラ(障害物の向こうにあっても見える)
const auraMaterial = (() => {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(80, 200, 255, 0.9)");
  grad.addColorStop(0.4, "rgba(30, 120, 255, 0.6)");
  grad.addColorStop(1, "rgba(0, 60, 255, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c),
    transparent: true,
    depthTest: false, // 手前の壁に隠れないようにする
    depthWrite: false,
    fog: false,
  });
})();

function addGroundGun(x, z, answer, needLeave = false) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.25, 1),
    new THREE.MeshStandardMaterial({ color: 0x333344 })
  );
  body.castShadow = true;
  g.add(body);
  const aura = new THREE.Sprite(auraMaterial);
  aura.scale.set(2, 2, 1);
  g.add(aura);
  const label = makeLabel(String(answer));
  label.scale.set(1.2, 0.6, 1);
  label.position.y = 0.8;
  g.add(label);
  g.position.set(x, 0.6, z);
  scene.add(g);
  groundGuns.push({ mesh: g, answer, needLeave });
}

// 銃を手に持つ
function holdGun(answer) {
  loadedAnswer = answer;
  gun.visible = true;
  gunLabel.material.map = makeLabel(String(answer)).material.map;
  msg.textContent = `銃: ${answer} (${isTouch ? "撃つボタン" : "右クリック"}で撃つ)`;
}

// 敵の答えと同じ数字の銃・敵・ハートを置く場所(ステージごとにbuildStageMapで切りかえる)
let gunSpots = [];
let enemySpots = [];

// 回復アイテム(ハートの形)。ハートが減っているときに近づくと1つ回復
const healItems = [];
let healSpots = [];
const heartGeo = (() => {
  const s = new THREE.Shape();
  s.moveTo(0.25, 0.25);
  s.bezierCurveTo(0.25, 0.25, 0.2, 0, 0, 0);
  s.bezierCurveTo(-0.3, 0, -0.3, 0.35, -0.3, 0.35);
  s.bezierCurveTo(-0.3, 0.55, -0.1, 0.77, 0.25, 0.95);
  s.bezierCurveTo(0.6, 0.77, 0.8, 0.55, 0.8, 0.35);
  s.bezierCurveTo(0.8, 0.35, 0.8, 0, 0.5, 0);
  s.bezierCurveTo(0.35, 0, 0.25, 0.25, 0.25, 0.25);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.25, bevelEnabled: false });
  g.translate(-0.25, -0.5, -0.125);
  return g;
})();
const heartMat = new THREE.MeshStandardMaterial({ color: 0xff3355, emissive: 0x660011 });

function addHealItem(x, z) {
  const mesh = new THREE.Mesh(heartGeo, heartMat);
  mesh.scale.setScalar(0.9);
  mesh.position.set(x, 1, z);
  mesh.castShadow = true;
  scene.add(mesh);
  healItems.push({ mesh, baseY: 1, t: Math.random() * 6 });
}

// 難易度ごとの敵の数とボスの体力
const DIFFICULTIES = {
  easy: { enemies: 2, bossHp: 200, noCharge: true, singleShot: true, noRain: true }, // 突進なし・ボスの弾は1つ・隕石なし
  normal: { enemies: 2, bossHp: 200, octopusShockwave: true }, // タコの衝撃波あり
  hard: { enemies: 5, bossHp: 500, chargeThroughWalls: true, octopusShockwave: true },
  // 超！激むず: 一回ゲームクリアすると遊べる。隕石がふってくる間隔も短い
  extreme: { enemies: 7, bossHp: 1000, chargeThroughWalls: true, octopusShockwave: true, rainInterval: 3, oneHeart: true },
};
const MAX_STAGE = STAGES.length; // 全5ステージ。最後のボスをたおすとゲームクリア

// 難易度に合わせて敵と銃を配置する(スタート時に1回呼ぶ)
let currentDiff = DIFFICULTIES.normal;
let bossSpawned = false;

function setupGame(key) {
  currentDiff = DIFFICULTIES[key];
  // 超！激むず: ハートは1つだけ。体力の強化もできない
  if (currentDiff.oneHeart) {
    maxHearts = hearts = 1;
    upgrades.find((u) => u.name === "体力").max = 0;
    drawHearts();
  }
  stage = 0;
  startStage();
}

// チェックポイント: ステージが始まったときのポイントと強さを覚えておく
let checkpoint = null;
function saveCheckpoint() {
  checkpoint = {
    points, maxHearts, playerDamage, moveSpeed,
    levels: upgrades.map((u) => u.level),
  };
}

// 死んでしまったら、チェックポイント(今のステージの最初)からやり直す
function retryStage() {
  clearBattle();
  ({ points, maxHearts, playerDamage, moveSpeed } = checkpoint);
  upgrades.forEach((u, i) => (u.level = checkpoint.levels[i]));
  hearts = maxHearts;
  invincible = 0;
  drawHearts();
  hitEl.style.opacity = 0;
  resetKeys();
  gameOver = false;
  document.getElementById("gameover").style.display = "none";
  stage--; // startStageで1つ増えるので、同じステージになる
  startStage();
  renderer.domElement.requestPointerLock();
}

// 新しいステージ: マップを切りかえて敵を並べなおす。ステージが進むほど敵が1体ずつ増え、ボスの体力も100ずつ増える
function startStage() {
  stage++;
  buildStageMap(stage - 1);
  // ステージごとにマップの形が変わるので、プレイヤーをマップの中心(必ず壁の中)に戻す
  player.position.set(0, PLAYER_H / 2, 0);
  vy = 0;
  onGround = true;
  for (const en of enemies) scene.remove(en.mesh);
  enemies.length = 0;
  for (const h of healItems) scene.remove(h.mesh);
  healItems.length = 0;
  bossSpawned = false;
  bossHp = currentDiff.bossHp + 100 * (stage - 1);
  gunSpots.sort(() => Math.random() - 0.5);
  healSpots.slice(0, 3).forEach(([x, z]) => addHealItem(x, z));
  const count = Math.min(enemySpots.length, currentDiff.enemies + stage - 1);
  for (let i = 0; i < count; i++) {
    const en = addEnemy(enemySpots[i][0], enemySpots[i][1]);
    addGroundGun(gunSpots[i][0], gunSpots[i][1], en.answer);
  }
  renderUpgrades();
  saveCheckpoint();
  msg.textContent = `${STAGES[stage - 1].title} スタート`;
}

// ボスの答えの銃を置く(まちがいの銃も2丁まぜる)
function placeBossGuns(answer) {
  for (const gg of groundGuns) scene.remove(gg.mesh);
  groundGuns.length = 0;
  loadedAnswer = null;
  gun.visible = false;
  gunSpots.sort(() => Math.random() - 0.5);
  addGroundGun(gunSpots[0][0], gunSpots[0][1], answer);
  for (let i = 1; i <= 2; i++) {
    let wrong;
    do {
      wrong = randomProblem().answer;
    } while (wrong === answer);
    addGroundGun(gunSpots[i][0], gunSpots[i][1], wrong);
  }
  // 生きている分身の答えの銃も置く(同じ答えは1丁だけ)
  const cloneAnswers = new Set(enemies.filter((e) => e.alive && !e.boss).map((e) => e.answer));
  cloneAnswers.delete(answer);
  let n = 0;
  for (const a of cloneAnswers) {
    const spot = gunSpots[3 + (n++ % (gunSpots.length - 3))];
    addGroundGun(spot[0], spot[1], a);
  }
}

// スライムの見た目にする(つぶれた球に目を2つつける)
const SLIME_COLOR = 0x44cc66;
function makeSlime(en) {
  const geo = new THREE.SphereGeometry(en.w / 2, 24, 16);
  geo.scale(1.2, en.h / en.w, 1.2);
  en.mesh.geometry = geo;
  en.mesh.material.color.setHex(SLIME_COLOR);
  en.mesh.material.transparent = true;
  en.mesh.material.opacity = 0.85;
  en.color = SLIME_COLOR;
  // 目はプレイヤーから見えるように、4方向につける
  const eyeGeo = new THREE.SphereGeometry(en.w * 0.07, 8, 8);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x112211 });
  for (let i = 0; i < 4; i++) {
    for (const side of [-0.18, 0.18]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * en.w, en.h * 0.15, en.w * 0.55);
      eye.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.PI / 2) * i);
      en.mesh.add(eye);
    }
  }
}

// スライムのボスが、ちっちゃい分身を作り出す
const CLONE_COUNT = 3;
const CLONE_SIZE = 1;
const CLONE_HP = 10;
function spawnClones(boss) {
  const limitX = FIELD_X - 5;
  const limitZ = FIELD_Z - 5;
  for (let i = 0; i < CLONE_COUNT; i++) {
    const ang = (Math.PI * 2 * i) / CLONE_COUNT;
    const x = Math.max(-limitX, Math.min(limitX, boss.mesh.position.x + Math.cos(ang) * 4));
    const z = Math.max(-limitZ, Math.min(limitZ, boss.mesh.position.z + Math.sin(ang) * 4));
    const clone = addEnemy(x, z, false, { noLook: true });
    clone.w = CLONE_SIZE;
    clone.h = CLONE_SIZE;
    clone.hp = CLONE_HP;
    clone.maxHp = CLONE_HP;
    clone.mesh.position.y = CLONE_SIZE / 2;
    makeSlime(clone);
    drawHpBar(clone);
  }
}

// ===== タコのボス(いかだの外の海から攻撃してくる) =====
const OCTOPUS_COLOR = 0xdd4466;
const TENTACLE_INTERVAL = 5;   // 触手攻撃の間隔
const TENTACLE_WARN = 1.2;     // 触手を振り上げてから振り下ろすまでの予告時間
const TENTACLE_LOCK = 0.5;     // 振り下ろす何秒前にねらいが固定されるか
const TENTACLE_SLAM = 0.25;    // 振り下ろすのにかかる時間
const TENTACLE_STAY = 0.6;     // たたきつけたあと残っている時間
const TENTACLE_RAISE = 0.9;    // 振り上げる角度
const TENTACLE_SWEEP = 2;      // 横なぎで、いかだを端から端まで通る時間
const TENTACLE_LENGTH = 95;    // いかだのどこにでも届く長さ
const INK_INTERVAL = 8;        // すみをはく間隔
const INK_SPEED = 18;
const BLIND_TIME = 3;          // すみで前が見えなくなる秒数

let tentacle = null;
let inkBall = null;
let blindTimer = 0;

// すみがかかったときに画面をおおう黒いしみ
const inkEl = document.createElement("div");
inkEl.style.cssText = "position:fixed; inset:0; z-index:5; pointer-events:none; opacity:0;" +
  "background: radial-gradient(circle at 50% 50%, #000 0 30%, transparent 55%)," +
  "radial-gradient(circle at 20% 30%, #000 0 22%, transparent 36%)," +
  "radial-gradient(circle at 80% 70%, #000 0 25%, transparent 40%)," +
  "rgba(0, 0, 0, 0.8);";
document.body.appendChild(inkEl);

// 箱の敵をタコの見た目に変える
function makeOctopus(en) {
  en.octopus = true;
  en.w = 5;
  en.h = 6;
  en.s = 2.5;
  en.color = OCTOPUS_COLOR;
  const head = new THREE.SphereGeometry(2.5, 24, 16);
  head.scale(1, 1.2, 1);
  en.mesh.geometry = head;
  en.mesh.material.color.setHex(OCTOPUS_COLOR);
  en.mesh.position.set(0, en.h / 2, FIELD_Z + 4);
  // 目(いかだの方を向く)
  for (const x of [-0.9, 0.9]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    eye.position.set(x, 0.4, -2.2);
    const black = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 10), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    black.position.z = -0.45;
    eye.add(black);
    en.mesh.add(eye);
  }
  // 足
  const legGeo = new THREE.CylinderGeometry(0.5, 0.2, 3.5, 10);
  for (let i = 0; i < 8; i++) {
    const ang = (Math.PI * 2 * i) / 8;
    const leg = new THREE.Mesh(legGeo, en.mesh.material);
    leg.position.set(Math.cos(ang) * 2.6, -2.2, Math.sin(ang) * 2.6);
    leg.rotation.set(Math.sin(ang) * -0.8, 0, Math.cos(ang) * 0.8);
    en.mesh.add(leg);
  }
  en.label.scale.set(6, 3, 1);
  en.bar.sprite.scale.set(6, 0.7, 1);
  en.tentacleTimer = 3;
  en.inkTimer = 6;
}

// プレイヤーがタコから見てどの角度にいるか(0がまっすぐ手前)
function angleFrom(origin) {
  return Math.atan2(player.position.x - origin.x, origin.z - player.position.z);
}

// 触手を出す(縦の振り下ろしか、横なぎかはランダム)
function startTentacle(boss) {
  const geo = new THREE.CylinderGeometry(0.4, 0.9, TENTACLE_LENGTH, 12);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -TENTACLE_LENGTH / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: OCTOPUS_COLOR }));
  mesh.position.set(boss.mesh.position.x, 0.5, boss.mesh.position.z);
  mesh.rotation.order = "YXZ"; // 向き(y)を決めてから、上下(x)に動かす
  scene.add(mesh);
  if (Math.random() < 0.5) {
    // 縦: 振り上げて、プレイヤーをねらう
    const angle = angleFrom(mesh.position);
    mesh.rotation.set(TENTACLE_RAISE, -angle, 0);
    tentacle = { mesh, type: "slam", t: 0, angle, hitChecked: false };
    msg.textContent = "触手を振り上げた! 点滅したら横によけて!";
  } else {
    // 横: 右か左の端から出てくる
    const dir = Math.random() < 0.5 ? 1 : -1;
    const angle = -1.6 * dir;
    mesh.rotation.set(0, -angle, 0);
    tentacle = { mesh, type: "sweep", t: 0, angle, dir };
    msg.textContent = `触手が${dir > 0 ? "左" : "右"}から横に来る! タイミングよくジャンプ!`;
  }
}
// ----- 衝撃波(ふつう・むずかしいのみ)-----
// 触手をたたきつけた場所から、輪っかが広がる。地面にいると当たるので、タイミングよくジャンプ!
const SHOCK_SPEED = 8;       // 輪が広がる速さ
const SHOCK_WIDTH = 1.2;     // 輪の太さ
const SHOCK_MAX = 70;        // ここまで広がったら消える
const SHOCK_SAFE_HEIGHT = 0.8; // 足がこれより高ければジャンプでよけられる
const BARRAGE_COUNT = 8;     // 連打の回数
const BARRAGE_GAP = 0.9;     // 連打の間隔(ジャンプして着地できる長さ)
const STRIKE_WARN = 0.55;    // 連打の予告(赤い円)の時間
const BARRAGE_INTERVAL = 15; // 体力半分以下での、連打の間隔
const SHOCK_KEEP_AWAY = 7;   // ふつうの振り下ろしは、プレイヤーよりこれだけ手前にたたきつける
const shockwaves = [];
const strikes = [];
let barrage = null;

function spawnShockwave(x, z) {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.1, 0.1 + SHOCK_WIDTH, 48),
    new THREE.MeshBasicMaterial({ color: 0xffee66, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.12, z);
  scene.add(mesh);
  shockwaves.push({ mesh, x, z, radius: 0.5 });
}

// 連打の1発: 赤い円で予告してから、上からたたきつけて衝撃波を出す
function spawnStrike(x, z) {
  strikes.push({ x, z, t: 0, circle: makeDangerCircle(x, z, 1.8), pillar: null });
}

function updateShockwaves(dt) {
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const w = shockwaves[i];
    const before = w.radius;
    w.radius += SHOCK_SPEED * dt;
    w.mesh.geometry.dispose();
    w.mesh.geometry = new THREE.RingGeometry(Math.max(0, w.radius - SHOCK_WIDTH / 2), w.radius + SHOCK_WIDTH / 2, 48);
    // 輪が今のフレームでプレイヤーの位置を通りすぎたら、足が低いときは当たり
    const dist = Math.hypot(player.position.x - w.x, player.position.z - w.z);
    const feet = player.position.y - PLAYER_H / 2;
    if (dist > before - 0.6 && dist < w.radius + 0.6 && feet < SHOCK_SAFE_HEIGHT) damagePlayer();
    if (w.radius > SHOCK_MAX) {
      scene.remove(w.mesh);
      shockwaves.splice(i, 1);
    }
  }
}

function updateStrikes(dt) {
  // 連打: 一定の間隔で、タコの近くの左右に交互にたたきつける
  if (barrage) {
    barrage.timer -= dt;
    if (barrage.timer <= 0) {
      barrage.timer = BARRAGE_GAP;
      const x = Math.max(-FIELD_X + 2, Math.min(FIELD_X - 2, barrage.x + barrage.side * 2));
      const z = FIELD_Z - 3; // いかだの中の、タコに近い側
      spawnStrike(x, z);
      barrage.side = -barrage.side;
      barrage.left--;
      if (barrage.left <= 0) barrage = null;
    }
  }
  for (let i = strikes.length - 1; i >= 0; i--) {
    const s = strikes[i];
    s.t += dt;
    if (!s.pillar && s.t >= STRIKE_WARN) {
      // たたきつけた瞬間: 触手の柱を出して、衝撃波を発生させる
      scene.remove(s.circle);
      s.pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.6, 0.9, 7, 12),
        new THREE.MeshStandardMaterial({ color: OCTOPUS_COLOR })
      );
      s.pillar.position.set(s.x, 3.5, s.z);
      scene.add(s.pillar);
      spawnShockwave(s.x, s.z);
      if (Math.hypot(player.position.x - s.x, player.position.z - s.z) < 1.6) damagePlayer();
    } else if (s.pillar && s.t >= STRIKE_WARN + 0.3) {
      scene.remove(s.pillar);
      strikes.splice(i, 1);
    }
  }
}

function octopusMove(en, dt, time) {
  const pos = en.mesh.position;
  pos.x = Math.sin(time * 0.4) * 8;
  en.tentacleTimer -= dt;
  en.inkTimer -= dt;
  // 体力が半分以下になったら、ときどき連打(ふつう・むずかしいのみ)
  if (currentDiff.octopusShockwave && en.hp <= en.maxHp / 2 && !barrage && !tentacle) {
    en.barrageTimer = (en.barrageTimer === undefined ? 3 : en.barrageTimer) - dt;
    if (en.barrageTimer <= 0) {
      en.barrageTimer = BARRAGE_INTERVAL;
      barrage = { left: BARRAGE_COUNT, timer: 0.5, side: 1, x: pos.x };
      msg.textContent = "タコが連打してくる! 衝撃波をジャンプでよけて!";
    }
  }
  if (!tentacle && !barrage && en.tentacleTimer <= 0) {
    startTentacle(en);
    en.tentacleTimer = TENTACLE_INTERVAL;
  }
  if (!inkBall && en.inkTimer <= 0) {
    en.inkTimer = INK_INTERVAL;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 12), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    mesh.position.set(pos.x, 4, pos.z - 2.5);
    scene.add(mesh);
    const vel = player.position.clone().sub(mesh.position).normalize().multiplyScalar(INK_SPEED);
    inkBall = { mesh, vel, life: 6 };
    msg.textContent = "タコがすみをはいた! 横によけて!";
  }
}

// 触手とすみを動かして、当たったかを調べる
function updateOctopusAttacks(dt) {
  if (tentacle && tentacle.type === "sweep") {
    tentacle.t += dt;
    const sweep = (tentacle.t - TENTACLE_WARN) / TENTACLE_SWEEP;
    if (sweep < 0) {
      // 予告中は点滅する
      tentacle.mesh.visible = Math.floor(tentacle.t * 10) % 2 === 0;
    } else {
      tentacle.mesh.visible = true;
      const before = tentacle.angle;
      const now = tentacle.dir * (-1.6 + 3.2 * Math.min(1, sweep));
      tentacle.angle = now;
      tentacle.mesh.rotation.y = -now;
      // 触手がプレイヤーの角度を通りすぎた瞬間、足が低ければ当たり
      const target = angleFrom(tentacle.mesh.position);
      const passed = (target - before) * tentacle.dir > 0 && (target - now) * tentacle.dir <= 0;
      if (passed && player.position.y - PLAYER_H / 2 < 0.8) damagePlayer();
      if (sweep >= 1) {
        scene.remove(tentacle.mesh);
        tentacle = null;
      }
    }
  } else if (tentacle) {
    tentacle.t += dt;
    const slam = (tentacle.t - TENTACLE_WARN) / TENTACLE_SLAM;
    if (tentacle.t < TENTACLE_WARN - TENTACLE_LOCK) {
      // 振り上げている間はプレイヤーをねらう
      tentacle.angle = angleFrom(tentacle.mesh.position);
      tentacle.mesh.rotation.y = -tentacle.angle;
    } else if (slam < 0) {
      // ねらいが固定されたら点滅して知らせる
      tentacle.mesh.visible = Math.floor(tentacle.t * 12) % 2 === 0;
      msg.textContent = "触手が振り下ろされる! 横によけて!";
    } else {
      tentacle.mesh.visible = true;
      tentacle.mesh.rotation.x = TENTACLE_RAISE * (1 - Math.min(1, slam));
      // たたきつけた瞬間、触手の線の近くにいたら当たり
      if (slam >= 1 && !tentacle.hitChecked) {
        tentacle.hitChecked = true;
        const dx = player.position.x - tentacle.mesh.position.x;
        const dz = player.position.z - tentacle.mesh.position.z;
        const side = Math.abs(dx * Math.cos(tentacle.angle) + dz * Math.sin(tentacle.angle));
        if (side < 1.3) damagePlayer();
        // ふつう・むずかしい: たたきつけた場所から衝撃波が広がる
        if (currentDiff.octopusShockwave) {
          const a = tentacle.angle;
          const along = dx * Math.sin(a) - dz * Math.cos(a);
          const d = Math.max(6, Math.min(45, along - SHOCK_KEEP_AWAY));
          spawnShockwave(tentacle.mesh.position.x + Math.sin(a) * d, tentacle.mesh.position.z - Math.cos(a) * d);
          msg.textContent = "衝撃波! ジャンプでよけて!";
        }
      }
      if (tentacle.t >= TENTACLE_WARN + TENTACLE_SLAM + TENTACLE_STAY) {
        scene.remove(tentacle.mesh);
        tentacle = null;
      }
    }
  }
  if (inkBall) {
    inkBall.mesh.position.addScaledVector(inkBall.vel, dt);
    inkBall.life -= dt;
    const hit = inkBall.mesh.position.distanceTo(player.position) < 1.4;
    if (hit) {
      blindTimer = BLIND_TIME;
      msg.textContent = "すみがかかって前が見えない!";
    }
    if (hit || inkBall.life <= 0 || inkBall.mesh.position.y < 0) {
      scene.remove(inkBall.mesh);
      inkBall = null;
    }
  }
  updateStrikes(dt);
  updateShockwaves(dt);
  blindTimer = Math.max(0, blindTimer - dt);
  inkEl.style.opacity = Math.min(1, blindTimer); // 最後の1秒でだんだん見えてくる
}

// 触手・すみを片づける(ボスをたおしたときなど)
function clearOctopusAttacks() {
  if (tentacle) scene.remove(tentacle.mesh);
  if (inkBall) scene.remove(inkBall.mesh);
  for (const w of shockwaves) scene.remove(w.mesh);
  shockwaves.length = 0;
  for (const s of strikes) {
    scene.remove(s.circle);
    if (s.pillar) scene.remove(s.pillar);
  }
  strikes.length = 0;
  barrage = null;
  tentacle = null;
  inkBall = null;
  blindTimer = 0;
  inkEl.style.opacity = 0;
}

// 弾が当たる壁かどうか(海のステージの透明な壁は、弾は通りぬける)
function blocksBullet(s) {
  return !(s.boundary && STAGES[stage - 1].sea);
}

// ===== ドラゴンのボス(空を飛んで、ブレス・空からの突進・火の玉で攻撃する) =====
const DRAGON_COLOR = 0x338855;
const DRAGON_RAGE_COLOR = 0xcc2211;
const DRAGON_FLY_Y = 8;          // ふだん飛んでいる高さ
const DRAGON_BREATH_Y = 3.5;     // ブレスを吐くときの高さ
const BREATH_WARN = 1.5;         // ブレスの予告時間
const BREATH_LOCK = 0.3;         // 向きを止めてから、炎が出るまでの待ち時間
const BREATH_REST = 6;           // ブレスのあと、次の攻撃まで飛んでいる時間
const BREATH_TIME = 1.8;         // ブレスを吐いている時間
const BREATH_RANGE = 40;         // ブレスが届く距離
const BREATH_HALF_ANGLE = 0.2;   // ブレスの広がり(左右それぞれ。ラジアン)
const BREATH_TURN = 0.3;         // ブレス中に向きを変える速さ
const DIVE_WARN = 1.2;           // 突進の予告時間
const DIVE_TIME = 0.8;           // 空から地面まで突っこむ時間
const RAGE_STUN_TIME = 3;        // 怒った直後に動けない時間
const FIREBALL_INTERVAL = 12;    // 怒り状態の超巨大火の玉の間隔
const FIREBALL_WARN = 5;         // 火の玉が落ち始めるまでの時間(この間に端へ逃げる)
const FIREBALL_FALL = 1;         // 火の玉が落ちる時間
const FIREBALL_BLAST = 0.8;      // 爆発が広がって見える時間
const FIREBALL_SAFE_EDGE = 6;    // 外の壁からこの距離までは安全
const flames = [];     // ブレスの炎の粒
let megaFire = null;   // 怒り状態の超巨大火の玉
let diveMarker = null; // 突進してくる場所の目印
const flameGeo = new THREE.SphereGeometry(0.5, 8, 8);
const flameMats = [0xff5511, 0xff9922, 0xffcc33].map(
  (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 })
);

// 地面に出す赤い円(危ない場所の目印)
function makeDangerCircle(x, z, radius) {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 32),
    new THREE.MeshBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.45 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.06, z);
  scene.add(mesh);
  return mesh;
}

// 箱の敵をドラゴンの見た目に変える(顔は+zの向き)
function makeDragon(en) {
  en.dragon = true;
  en.w = 4;
  en.h = 3;
  en.s = 2;
  en.color = DRAGON_COLOR;
  const body = new THREE.SphereGeometry(1.5, 20, 14);
  body.scale(1, 0.9, 1.5);
  en.mesh.geometry = body;
  en.mesh.material.color.setHex(DRAGON_COLOR);
  // 体と同じ色の部品をつける
  const part = (geo, x, y, z, material = en.mesh.material) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    en.mesh.add(m);
    return m;
  };
  part(new THREE.BoxGeometry(0.8, 0.8, 1.6), 0, 0.9, 2);      // 首
  part(new THREE.BoxGeometry(1.4, 1.1, 1.6), 0, 1.4, 3);      // 頭
  part(new THREE.ConeGeometry(0.7, 3.5, 10), 0, 0, -3.6).rotation.x = -Math.PI / 2; // しっぽ
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xeeddbb });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffee00 });
  for (const side of [-1, 1]) {
    part(new THREE.ConeGeometry(0.18, 0.9, 8), side * 0.45, 2.3, 2.7, hornMat);
    part(new THREE.SphereGeometry(0.16, 8, 8), side * 0.45, 1.6, 3.8, eyeMat);
  }
  // 翼(羽ばたかせるので覚えておく)
  en.wings = [-1, 1].map((side) => {
    const geo = new THREE.BoxGeometry(4, 0.15, 2.2);
    geo.translate(side * 2, 0, 0);
    return part(geo, side * 1.2, 0.5, 0);
  });
  en.mesh.position.y = DRAGON_FLY_Y;
  en.baseY = DRAGON_FLY_Y - en.h / 2;
  en.label.scale.set(4.8, 2.4, 1);
  en.bar.sprite.scale.set(4.8, 0.55, 1);
  en.mode = "fly";
  en.modeTime = 3;
  en.nextAttack = "breath";
  en.raged = false;
  en.fireTimer = 1;
}

// 口からプレイヤーまでの間に障害物があるか(あればブレスは当たらない)
function isHidden(from) {
  const target = player.position;
  const steps = Math.ceil(from.distanceTo(target) / 0.4);
  const q = new THREE.Vector3();
  for (let i = 1; i < steps; i++) {
    q.copy(from).lerp(target, i / steps);
    const blocked = solids.some((s) => !s.boundary &&
      q.x > s.minX && q.x < s.maxX &&
      q.y > s.minY && q.y < s.maxY &&
      q.z > s.minZ && q.z < s.maxZ
    );
    if (blocked) return true;
  }
  return false;
}

function dragonMove(en, dt, time) {
  const pos = en.mesh.position;
  const baseColor = en.raged ? DRAGON_RAGE_COLOR : DRAGON_COLOR;
  en.mesh.material.color.setHex(baseColor);
  en.wings[0].rotation.z = -Math.sin(time * 6) * 0.4;
  en.wings[1].rotation.z = Math.sin(time * 6) * 0.4;
  const toPlayer = Math.atan2(player.position.x - pos.x, player.position.z - pos.z);

  // 体力が半分になったら怒り状態
  if (!en.raged && en.hp <= en.maxHp / 2) {
    en.raged = true;
    // 怒った直後は、攻撃をやめて少しのあいだ動けない
    en.mode = "stun";
    en.modeTime = RAGE_STUN_TIME;
    if (diveMarker) scene.remove(diveMarker);
    diveMarker = null;
    msg.textContent = "ドラゴンが怒った! 3秒間動けない! チャンス!";
  }
  if (en.raged) {
    en.fireTimer -= dt;
    // ブレスや突進の途中ではなく、飛んでいるときに始める
    if (en.fireTimer <= 0 && en.mode === "fly") {
      en.mode = "mega";
      startMegaFire();
    }
  }
  en.modeTime -= dt;
  if (en.mode === "fly") {
    // 空を大きく回りながら飛ぶ
    const k = Math.min(1, dt * 1.5);
    pos.x += (Math.cos(time * 0.5) * 12 - pos.x) * k;
    pos.z += (Math.sin(time * 0.5) * 12 - pos.z) * k;
    pos.y += (DRAGON_FLY_Y - pos.y) * k;
    en.mesh.rotation.y = toPlayer;
    if (en.modeTime <= 0) {
      if (en.nextAttack === "dive" && !currentDiff.noCharge) {
        en.mode = "diveWarn";
        en.modeTime = DIVE_WARN;
        en.target = new THREE.Vector3(player.position.x, en.h / 2, player.position.z);
        diveMarker = makeDangerCircle(en.target.x, en.target.z, 3);
        en.nextAttack = "breath";
        msg.textContent = "ドラゴンが空から突っこんでくる! 赤い円から逃げて!";
      } else {
        en.mode = "breathWarn";
        en.modeTime = BREATH_WARN + BREATH_LOCK;
        en.nextAttack = "dive";
        msg.textContent = "ドラゴンが息を吸いこんだ! 障害物にかくれて!";
      }
    }
  } else if (en.mode === "mega") {
    // 真ん中の空で、火の玉が爆発し終わるまで羽ばたき続ける
    const k = Math.min(1, dt * 2);
    pos.x += (0 - pos.x) * k;
    pos.z += (0 - pos.z) * k;
    pos.y += (DRAGON_FLY_Y - pos.y) * k;
    en.mesh.rotation.y = toPlayer;
    if (!megaFire) {
      en.mode = "fly";
      en.modeTime = 3;
      en.fireTimer = FIREBALL_INTERVAL;
    }
  } else if (en.mode === "breathWarn") {
    pos.y += (DRAGON_BREATH_Y - pos.y) * Math.min(1, dt * 3);
    // 発射の直前は向きを変えない
    if (en.modeTime > BREATH_LOCK) en.mesh.rotation.y = toPlayer;
    en.mesh.material.color.setHex(Math.floor(en.modeTime * 10) % 2 ? 0xff9922 : baseColor);
    if (en.modeTime <= 0) {
      en.mode = "breath";
      en.modeTime = BREATH_TIME;
    }
  } else if (en.mode === "breath") {
    // ゆっくりプレイヤーの方を向きながら炎を吐く
    const diff = Math.atan2(Math.sin(toPlayer - en.mesh.rotation.y), Math.cos(toPlayer - en.mesh.rotation.y));
    en.mesh.rotation.y += Math.max(-BREATH_TURN * dt, Math.min(BREATH_TURN * dt, diff));
    const face = en.mesh.rotation.y;
    const mouth = new THREE.Vector3(pos.x + Math.sin(face) * 3.8, pos.y + 1.2, pos.z + Math.cos(face) * 3.8);
    // 炎の粒を飛ばす
    for (let i = 0; i < 4; i++) {
      const ang = face + (Math.random() * 2 - 1) * BREATH_HALF_ANGLE;
      const mesh = new THREE.Mesh(flameGeo, flameMats[i % flameMats.length]);
      mesh.position.copy(mouth);
      scene.add(mesh);
      const vel = new THREE.Vector3(Math.sin(ang) * 30, -2 - Math.random() * 5, Math.cos(ang) * 30);
      flames.push({ mesh, vel, life: 1.2 });
    }
    // 当たり判定: 炎の広がりの中にいて、かくれていなければダメージ
    const off = Math.atan2(player.position.x - pos.x, player.position.z - pos.z) - face;
    const inCone = Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < BREATH_HALF_ANGLE;
    const dist = Math.hypot(player.position.x - pos.x, player.position.z - pos.z);
    if (inCone && dist < BREATH_RANGE && !isHidden(mouth)) damagePlayer();
    if (en.modeTime <= 0) {
      en.mode = "fly";
      en.modeTime = BREATH_REST;
    }
  } else if (en.mode === "diveWarn") {
    en.mesh.rotation.y = Math.atan2(en.target.x - pos.x, en.target.z - pos.z);
    if (en.modeTime <= 0) {
      en.mode = "dive";
      en.modeTime = DIVE_TIME;
      en.diveFrom = pos.clone();
    }
  } else if (en.mode === "dive") {
    pos.lerpVectors(en.diveFrom, en.target, Math.min(1, 1 - en.modeTime / DIVE_TIME));
    if (en.modeTime <= 0) {
      const near = Math.hypot(player.position.x - pos.x, player.position.z - pos.z) < 3.2;
      if (near) damagePlayer();
      scene.remove(diveMarker);
      diveMarker = null;
      en.mode = "stun"; // 地面に降りて、少しのあいだ動けない
      en.modeTime = BOSS_STUN_TIME;
      msg.textContent = "ドラゴンが地面に降りた! チャンス!";
    }
  } else {
    en.mesh.material.color.setHex(0xaaaaaa);
    if (en.modeTime <= 0) {
      en.mode = "fly";
      en.modeTime = 3;
    }
  }
  en.baseY = pos.y - en.h / 2; // 頭の上の問題と体力バーを、体の高さに合わせる
}

// 炎の粒と火の玉を動かす
function updateDragonAttacks(dt) {
  for (let i = flames.length - 1; i >= 0; i--) {
    const f = flames[i];
    f.mesh.position.addScaledVector(f.vel, dt);
    f.mesh.scale.addScalar(dt * 2);
    f.life -= dt;
    const q = f.mesh.position;
    const hitSolid = solids.some((s) =>
      q.x > s.minX && q.x < s.maxX && q.y > s.minY && q.y < s.maxY && q.z > s.minZ && q.z < s.maxZ
    );
    if (f.life <= 0 || q.y < 0 || hitSolid) {
      scene.remove(f.mesh);
      flames.splice(i, 1);
    }
  }
  updateMegaFire(dt);
}

// 超巨大火の玉を出す(危ない場所を赤い四角で知らせる)
function startMegaFire() {
  const size = (FIELD_X - FIREBALL_SAFE_EDGE) * 2;
  const marker = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.45 })
  );
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.07;
  scene.add(marker);
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xff5511, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
  );
  ball.position.set(0, 24, 0);
  scene.add(ball);
  megaFire = { marker, ball, t: 0, hit: false };
}

function updateMegaFire(dt) {
  if (!megaFire) return;
  const f = megaFire;
  f.t += dt;
  const half = FIELD_X - FIREBALL_SAFE_EDGE;
  if (f.t < FIREBALL_WARN) {
    // 空でだんだん大きくなる
    f.ball.scale.setScalar(1 + 9 * (f.t / FIREBALL_WARN));
    f.marker.material.opacity = 0.35 + 0.15 * Math.sin(f.t * 10);
    msg.textContent = `超巨大な火の玉が来る! 端っこへ逃げて! あと${Math.ceil(FIREBALL_WARN + FIREBALL_FALL - f.t)}`;
  } else if (f.t < FIREBALL_WARN + FIREBALL_FALL) {
    f.ball.position.y = 24 * (1 - (f.t - FIREBALL_WARN) / FIREBALL_FALL);
  } else {
    // 着地: 爆発が広がる。端っこにいなければダメージ(1回だけ)
    if (!f.hit) {
      f.hit = true;
      f.ball.position.y = 0;
      if (Math.abs(player.position.x) < half && Math.abs(player.position.z) < half) damagePlayer();
    }
    const blast = (f.t - FIREBALL_WARN - FIREBALL_FALL) / FIREBALL_BLAST;
    f.ball.scale.setScalar(10 + (half - 10) * Math.min(1, blast));
    f.ball.material.opacity = 0.85 * Math.max(0, 1 - blast);
    if (blast >= 1) removeMegaFire();
  }
}

function removeMegaFire() {
  if (!megaFire) return;
  scene.remove(megaFire.marker);
  scene.remove(megaFire.ball);
  megaFire = null;
}
// 炎・火の玉・目印を片づける
function clearDragonAttacks() {
  for (const f of flames) scene.remove(f.mesh);
  removeMegaFire();
  if (diveMarker) scene.remove(diveMarker);
  flames.length = 0;
  diveMarker = null;
}

// ===== 牛とUFOのボスの見た目 =====
// 敵の体に部品を1つ足す
function addPart(en, geometry, color, x, y, z) {
  const part = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
  part.position.set(x, y, z);
  part.castShadow = true;
  en.mesh.add(part);
  return part;
}

// 箱の敵を牛の見た目に変える(顔は+zの向き)
function makeCow(en) {
  en.cow = true;
  en.color = 0xffffff;
  en.mesh.geometry = new THREE.BoxGeometry(2, 1.6, 2.8);
  en.mesh.material.color.setHex(en.color);
  addPart(en, new THREE.BoxGeometry(1.2, 1.2, 0.9), 0xffffff, 0, 0.7, 1.75);  // 頭
  addPart(en, new THREE.BoxGeometry(0.9, 0.5, 0.3), 0xffaaaa, 0, 0.35, 2.3);  // 鼻
  for (const side of [-1, 1]) {
    addPart(en, new THREE.SphereGeometry(0.12, 8, 8), 0x111111, side * 0.32, 0.9, 2.23);          // 目
    addPart(en, new THREE.SphereGeometry(0.08, 8, 8), 0x884444, side * 0.2, 0.35, 2.46);          // 鼻の穴
    addPart(en, new THREE.ConeGeometry(0.15, 0.6, 8), 0xeecc88, side * 0.45, 1.55, 1.7);          // 角
    addPart(en, new THREE.BoxGeometry(0.45, 0.25, 0.2), 0x222222, side * 0.8, 1.05, 1.6);         // 耳
    for (const z of [-1, 1]) {
      addPart(en, new THREE.BoxGeometry(0.45, 0.85, 0.45), 0xeeeeee, side * 0.7, -1.18, z);      // 足
    }
    addPart(en, new THREE.BoxGeometry(0.04, 0.8, 0.9), 0x222222, side * 1.01, 0.15, side * 0.4); // 横のぶち
  }
  addPart(en, new THREE.BoxGeometry(1, 0.04, 1.1), 0x222222, 0.3, 0.81, -0.5);   // 背中のぶち
  addPart(en, new THREE.BoxGeometry(0.12, 1.2, 0.12), 0x222222, 0, -0.1, -1.46); // しっぽ
}

// 箱の敵をUFOの見た目に変える
function makeUfo(en) {
  en.ufo = true;
  en.color = 0xaab4c4;
  const disc = new THREE.SphereGeometry(2, 32, 16);
  disc.scale(1, 0.35, 1);
  en.mesh.geometry = disc;
  en.mesh.material.color.setHex(en.color);
  const dome = addPart(en, new THREE.SphereGeometry(0.9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0x66ddff, 0, 0.5, 0);
  dome.material.transparent = true;
  dome.material.opacity = 0.7;
  // まわりに光るライトをつける
  for (let i = 0; i < 8; i++) {
    const ang = (Math.PI * 2 * i) / 8;
    const light = addPart(en, new THREE.SphereGeometry(0.2, 10, 10), 0xffee33, Math.cos(ang) * 1.9, -0.1, Math.sin(ang) * 1.9);
    light.material.emissive.setHex(0xaa8800);
  }
}

// ボスの問題を新しいものに変える(前の問題の銃は使えなくなる)
function newBossProblem(en) {
  let p;
  do {
    p = randomProblem();
  } while (p.answer === en.answer);
  en.answer = p.answer;
  en.label.material.map = makeLabel(p.text).material.map;
  placeBossGuns(en.answer);
}

function spawnBoss() {
  bossSpawned = true;
  const st = STAGES[stage - 1];
  const boss = addEnemy(0, 16, true, {
    radius: st.bossRadius,
    flying: st.bossFlying,
    attack: st.bossAttack,
  });
  if (st.slimeBoss) {
    boss.slime = true;
    makeSlime(boss);
  }
  if (st.cowBoss) makeCow(boss);
  if (st.ufoBoss) makeUfo(boss);
  if (st.octopusBoss) makeOctopus(boss);
  if (st.dragonBoss) makeDragon(boss);
  placeBossGuns(boss.answer);
  // ボス戦の前に、回復アイテムを追加で2つ置く
  healSpots.slice(3).forEach(([x, z]) => addHealItem(x, z));
  msg.textContent = `ボスが現れた! 体力${bossHp}`;
}

function defeat(en) {
  en.alive = false;
  scene.remove(en.label);
  scene.remove(en.bar.sprite);
  // たおした敵の数だけポイントがもらえる
  points += en.boss ? BOSS_POINTS : 1;
  renderUpgrades();
  const left = enemies.filter((e) => e.alive).length;
  msg.textContent = left ? `たおした! +1pt 残り${left}体` : "全員たおした! +1pt";
  if (en.boss) {
    clearOctopusAttacks();
    clearDragonAttacks();
    for (const other of enemies) {
      if (!other.alive) continue;
      other.alive = false;
      other.fall = 1;
      scene.remove(other.mesh);
      scene.remove(other.label);
      scene.remove(other.bar.sprite);
    }
    for (const b of bullets) scene.remove(b.mesh);
    bullets.length = 0;
    for (const h of hazards) {
      scene.remove(h.marker);
      if (h.rock) scene.remove(h.rock);
    }
    hazards.length = 0;
    if (en.sightMesh) scene.remove(en.sightMesh);
    if (en.beamMesh) scene.remove(en.beamMesh);
    if (stage >= MAX_STAGE) {
      msg.textContent = `ボスをたおした! +${BOSS_POINTS}pt ゲームクリア!`;
      gameOver = true;
      document.exitPointerLock();
      // はじめてのクリアなら、超！激むずが遊べるようになったことを知らせる
      if (!localStorage.getItem(CLEARED_KEY)) {
        localStorage.setItem(CLEARED_KEY, "1");
        document.getElementById("unlockMsg").style.display = "block";
      }
      document.getElementById("clear").style.display = "flex";
    } else {
      msg.textContent = `ボスをたおした! +${BOSS_POINTS}pt まもなく次のステージ`;
      setTimeout(() => {
        if (!gameOver) startStage();
      }, 3000);
    }
  } else if (!left && !bossSpawned) {
    spawnBoss();
  }
  if (!enemies.some((e) => e.alive && e.answer === loadedAnswer)) {
    loadedAnswer = null;
    gun.visible = false;
  }
  // 持ち主のいなくなった銃は片づける
  for (let i = groundGuns.length - 1; i >= 0; i--) {
    const gg = groundGuns[i];
    if (enemies.some((e) => e.alive && e.answer === gg.answer)) continue;
    if (bossSpawned && !en.boss) continue; // ボス戦中は、まちがいの銃も残しておく
    scene.remove(gg.mesh);
    groundGuns.splice(i, 1);
  }
}

// 敵・弾・落ちてくる岩・銃・ボスの攻撃をぜんぶ片づける
function clearBattle() {
  // 敵・弾・落ちてくる岩・銃をぜんぶ片づける
  for (const en of enemies) {
    scene.remove(en.mesh);
    scene.remove(en.label);
    scene.remove(en.bar.sprite);
    if (en.sightMesh) scene.remove(en.sightMesh);
    if (en.beamMesh) scene.remove(en.beamMesh);
  }
  for (const b of [...bullets, ...playerBullets]) scene.remove(b.mesh);
  bullets.length = 0;
  playerBullets.length = 0;
  for (const h of hazards) {
    scene.remove(h.marker);
    if (h.rock) scene.remove(h.rock);
  }
  hazards.length = 0;
  for (const gg of groundGuns) scene.remove(gg.mesh);
  groundGuns.length = 0;
  loadedAnswer = null;
  gun.visible = false;

  enemies.length = 0;
  clearOctopusAttacks();
  clearDragonAttacks();
}

// 管理者用: 一時停止画面のボタンで先に進む(ザコ戦中ならボス戦へ、ボス戦中なら次のステージへ)
function adminClearStage() {
  // ボスをたおして次のステージを待っている間は、何もしない(2つ進むのを防ぐ)
  if (bossSpawned && !enemies.some((e) => e.boss && e.alive)) return;
  clearBattle();

  if (!bossSpawned) {
    spawnBoss();
    closePause();
  } else if (stage >= MAX_STAGE) {
    gameOver = true;
    document.getElementById("pause").style.display = "none";
    document.getElementById("clear").style.display = "flex";
  } else {
    startStage();
    closePause();
  }
}

document.getElementById("adminClear").addEventListener("click", () => {
  if (paused && !gameOver) adminClearStage();
});

// 右クリックで銃を撃つ
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("mousedown", (e) => {
  if (e.button !== 2 || gameOver) return;
  if (document.pointerLockElement !== renderer.domElement) return;
  shootGun();
});

// 持っている銃を撃つ(右クリックと、タブレットの「撃つ」ボタンで使う)
function shootGun() {
  if (loadedAnswer === null) {
    msg.textContent = "先に銃を拾ってね";
    return;
  }
  // 視点に関係なく、プレイヤーの目の位置から、見ている向きに撃つ
  const dir = new THREE.Vector3(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch)
  );
  const eye = new THREE.Vector3(player.position.x, player.position.y + EYE_OFFSET, player.position.z);
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x33ddff })
  );
  mesh.position.copy(eye).addScaledVector(dir, 0.6);
  scene.add(mesh);
  playerBullets.push({ mesh, vel: dir.multiplyScalar(PLAYER_BULLET_SPEED), life: 2, answer: loadedAnswer });
}

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const BOSS_COLOR = 0x7722aa;
const BOSS_ALERT_COLOR = 0xff2222;

// 降ってくる攻撃: プレイヤーの近くに警告の円を出す(1つ目はプレイヤーの真上)
function spawnRain(count) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = i === 0 ? 0 : 2 + Math.random() * 4;
    const x = Math.max(-FIELD_X + 2, Math.min(FIELD_X - 2, player.position.x + Math.cos(ang) * dist));
    const z = Math.max(-FIELD_Z + 2, Math.min(FIELD_Z - 2, player.position.z + Math.sin(ang) * dist));
    const marker = new THREE.Mesh(
      new THREE.CircleGeometry(RAIN_RADIUS, 24),
      new THREE.MeshBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.4 })
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(x, 0.05, z);
    scene.add(marker);
    hazards.push({ x, z, t: 0, marker, rock: null });
  }
}

function updateHazards(dt) {
  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i];
    h.t += dt;
    if (!h.rock) {
      h.marker.material.opacity = 0.3 + 0.25 * Math.sin(h.t * 15);
      if (h.t >= RAIN_WARN) {
        h.rock = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 1.4, 1.4),
          new THREE.MeshStandardMaterial({ color: 0x665544 })
        );
        h.rock.castShadow = true;
        h.rock.position.set(h.x, 14, h.z);
        scene.add(h.rock);
      }
      continue;
    }
    h.rock.position.y -= 35 * dt;
    h.rock.rotation.x += dt * 5;
    if (h.rock.position.y > 0.7) continue;
    // 着地: 範囲内で、ジャンプで避けていなければダメージ
    const near = Math.hypot(player.position.x - h.x, player.position.z - h.z) < RAIN_RADIUS + 0.4;
    if (near && player.position.y - PLAYER_H / 2 < 1.2) damagePlayer();
    scene.remove(h.marker);
    scene.remove(h.rock);
    hazards.splice(i, 1);
  }
}

// ビームの狙いを示す赤い線(点滅)。ねらいはプレイヤーの体の高さへ
function updateBeamSight(en) {
  const pos = en.mesh.position;
  if (!en.sightMesh) en.sightMesh = makeBeamMesh(0xff3333, 0.6);
  // 発射の直前はねらいを動かさず、点滅をやめて太い線にする(よける合図)
  if (en.modeTime <= BEAM_LOCK_TIME) {
    en.sightMesh.visible = true;
    en.sightMesh.scale.x = en.sightMesh.scale.y = 0.2;
    msg.textContent = "ねらいが固定された! 横によけて!";
    return;
  }
  const target = new THREE.Vector3(player.position.x, player.position.y + PLAYER_H * 0.3, player.position.z);
  en.dashDir.copy(target).sub(pos).normalize();
  en.sightMesh.visible = Math.floor(en.modeTime * 10) % 2 === 0;
  aimBeamMesh(en.sightMesh, pos, target, 0.08);
}

// ビームを発射する: ねらいの線上にプレイヤーがいればダメージ。見た目のビームを長く伸ばす
function fireBeam(en) {
  if (en.sightMesh) en.sightMesh.visible = false;
  const pos = en.mesh.position;
  const dir = en.dashDir;
  const toPlayer = player.position.clone().sub(pos);
  const proj = toPlayer.dot(dir);
  if (proj > 0) {
    const closest = pos.clone().addScaledVector(dir, proj);
    if (closest.distanceTo(player.position) < 1) damagePlayer();
  }
  if (!en.beamMesh) en.beamMesh = makeBeamMesh(0xff2222, 0.9);
  en.beamMesh.visible = true;
  const far = pos.clone().addScaledVector(dir, 60);
  aimBeamMesh(en.beamMesh, pos, far, 0.4);
}

// ボスの動き: 通常は円を描いて歩く → たまに予備動作のあと突進(またはビーム)。降ってくる攻撃も定期的に出す
function bossMove(en, dt, a) {
  const pos = en.mesh.position;
  const color = en.mesh.material.color;

  en.chargeTimer -= dt;
  en.rainTimer -= dt;
  if (en.rainTimer <= 0 && !currentDiff.noRain) {
    en.rainTimer = currentDiff.rainInterval || BOSS_RAIN_INTERVAL;
    spawnRain(3 + Math.min(en.stage, 3));
  }

  if (en.mode === "patrol") {
    // 突進のあとも、円の軌道へなめらかに戻る
    const tx = en.homeX + Math.cos(a) * en.radius;
    const tz = en.homeZ + Math.sin(a) * en.radius;
    const k = Math.min(1, dt * 3);
    pos.x += (tx - pos.x) * k;
    pos.z += (tz - pos.z) * k;
    color.setHex(en.color || BOSS_COLOR);
    if (en.chargeTimer <= 0 && (en.attackType === "beam" || !currentDiff.noCharge)) {
      en.mode = "windup";
      en.modeTime = en.attackType === "beam" ? BOSS_WINDUP + BEAM_LOCK_TIME : BOSS_WINDUP;
      msg.textContent = en.attackType === "beam" ? "ボスがビームをためている!" : "ボスが突進してくる!";
    }
  } else if (en.mode === "windup") {
    en.modeTime -= dt;
    color.setHex(Math.floor(en.modeTime * 10) % 2 ? BOSS_ALERT_COLOR : en.color || BOSS_COLOR);
    if (en.attackType === "beam") {
      updateBeamSight(en);
    } else {
      en.dashDir.set(player.position.x - pos.x, 0, player.position.z - pos.z).normalize();
    }
    if (en.modeTime <= 0) {
      if (en.attackType === "beam") {
        fireBeam(en);
        en.mode = "beam";
        en.modeTime = BEAM_FIRE_TIME;
      } else {
        en.mode = "charge";
        en.modeTime = BOSS_CHARGE_MAX_TIME;
      }
    }
  } else if (en.mode === "beam") {
    en.modeTime -= dt;
    color.setHex(BOSS_ALERT_COLOR);
    if (en.modeTime <= 0) {
      if (en.beamMesh) en.beamMesh.visible = false;
      en.mode = "stun"; // ビームを撃ったあと、少しのあいだ動けない
      en.modeTime = BOSS_STUN_TIME;
      msg.textContent = "ボスがビームを撃ちおわった! チャンス!";
    }
  } else if (en.mode === "charge") {
    // 壁にぶつかるまでまっすぐ進む
    en.modeTime -= dt;
    color.setHex(BOSS_ALERT_COLOR);
    const prevX = pos.x;
    const prevZ = pos.z;
    pos.addScaledVector(en.dashDir, BOSS_CHARGE_SPEED * dt);
    const half = en.w / 2;
    // むずかしいではボスの突進は障害物を貫通する(外周の壁だけで止まる)
    const chargeSolids = currentDiff.chargeThroughWalls
      ? solids.filter((s) => s.boundary)
      : solids;
    const hitWall = chargeSolids.some((s) =>
      s.maxY >= 2 &&
      pos.x + half > s.minX && pos.x - half < s.maxX &&
      pos.z + half > s.minZ && pos.z - half < s.maxZ
    );
    const touch = Math.hypot(player.position.x - pos.x, player.position.z - pos.z) < half + 0.6;
    if (touch && player.position.y - PLAYER_H / 2 < en.h) damagePlayer();
    if (hitWall || en.modeTime <= 0) {
      pos.x = prevX;
      pos.z = prevZ;
      en.mode = "stun"; // 壁にぶつかって、少しのあいだ動けない
      en.modeTime = BOSS_STUN_TIME;
      msg.textContent = "ボスが壁にぶつかった! チャンス!";
    }
  } else {
    en.modeTime -= dt;
    color.setHex(0xaaaaaa);
    if (en.modeTime <= 0) {
      en.mode = "patrol";
      en.chargeTimer = BOSS_CHARGE_INTERVAL;
    }
  }
}

// ===== チュートリアル(操作を1つずつ練習する) =====
let tutorial = null; // チュートリアル中だけ使う
const tutorialEl = document.getElementById("tutorial");
const TUTORIAL_STEPS = [
  { text: "マウスで見回して、WASDか矢印キーで歩いてみよう", done: () => tutorial.walked > 5 },
  { text: "スペースキーでジャンプしてみよう", done: () => !onGround },
  { text: "敵が出た! 頭の上の問題の答えが書いてある銃を拾おう", done: () => loadedAnswer !== null },
  { text: "敵をねらって右クリック! 体力がなくなるまで撃とう", done: () => !enemies.some((e) => e.alive) },
  { text: "Pキーで一時停止して、ポイントで強化してみよう。もう一度Pでもどる", done: () => tutorial.paused },
  { text: "チュートリアルクリア! ボスの攻撃は、画面下のメッセージを見てよけよう", done: () => false },
];

function startTutorial() {
  if (started) return;
  started = true;
  operators = ["×"];
  currentDiff = DIFFICULTIES.easy;
  tutorial = { step: 0, walked: 0, paused: false, lastPos: new THREE.Vector3() };
  // 外周の壁だけの練習場を作る
  stage = 1;
  clearMap();
  for (const side of [-1, 1]) {
    addSolid(0, side * FIELD_Z, FIELD_X * 2 + WALL_T, WALL_H, WALL_T, 0xbbbbbb, true);
    addSolid(side * FIELD_X, 0, WALL_T, WALL_H, FIELD_Z * 2 + WALL_T, 0xbbbbbb, true);
  }
  bossSpawned = true; // 敵をたおしてもボスは出さない
  points = 2;         // 強化を試せるようにポイントを配る
  renderUpgrades();
  tutorial.lastPos.copy(player.position);
  startEl.style.display = "none";
  document.getElementById("adminClear").style.display = "none";
  document.getElementById("tutorialEnd").style.display = "inline-block";
  showTutorialStep();
  renderer.domElement.requestPointerLock();
}

function showTutorialStep() {
  tutorialEl.style.display = "block";
  let text = TUTORIAL_STEPS[tutorial.step].text;
  if (isTouch) {
    // タブレットでは、操作の言い方を置きかえる
    text = text
      .replace("マウスで見回して、WASDか矢印キーで歩いて", "右下のスティックで見回して、左下のスティックで歩いて")
      .replace("スペースキー", "ジャンプボタン")
      .replace("右クリック", "撃つボタン")
      .replace("Pキーで一時停止して", "一時停止ボタンを押して")
      .replace("もう一度Pでもどる", "「ゲームにもどる」でもどる");
  }
  tutorialEl.textContent = `${tutorial.step + 1}/${TUTORIAL_STEPS.length} ${text}`;
  if (tutorial.step === 2) {
    // 動かず撃ってこない練習用の敵と、その答えの銃を置く
    const en = addEnemy(0, -10);
    en.radius = 0;
    en.shotTimer = Infinity;
    addGroundGun(4, -4, en.answer);
  }
  if (tutorial.step === TUTORIAL_STEPS.length - 1) {
    tutorialEl.textContent += " (一時停止 →「チュートリアルを終わる」でスタート画面へ)";
  }
}

// 今の課題ができたら次へ進む
function updateTutorial() {
  if (!tutorial) return;
  tutorial.walked += Math.hypot(player.position.x - tutorial.lastPos.x, player.position.z - tutorial.lastPos.z);
  tutorial.lastPos.copy(player.position);
  if (!TUTORIAL_STEPS[tutorial.step].done()) return;
  tutorial.step++;
  tutorial.paused = false;
  showTutorialStep();
}

document.getElementById("tutorialStart").addEventListener("click", startTutorial);
document.getElementById("tutorialEnd").addEventListener("click", () => location.reload());

// ===== タブレット用の操作(スティック・ボタン・指で見回す) =====
const isTouch = window.matchMedia("(pointer: coarse)").matches;
const stick = { x: 0, y: 0 }; // スティックのかたむき(-1〜1)
const lookStick = { x: 0, y: 0 }; // 右の視点スティックのかたむき(-1〜1)
const LOOK_SPEED_X = 2.2; // 左右に見回す速さ
const LOOK_SPEED_Y = 1.5; // 上下に見回す速さ
const LOOK_DEAD = 0.15;   // これより小さいかたむきは無視する

function setupTouchControls() {
  document.body.classList.add("touch");
  // タブレットにはマウスロックがないので、何もしないようにする
  renderer.domElement.requestPointerLock = () => {};
  document.exitPointerLock = () => {};

  // スティックを1本分作る。指のかたむきを value に入れ、真ん中にもどすための関数を返す
  const setupStick = (baseId, knobId, value) => {
    const base = document.getElementById(baseId);
    const knob = document.getElementById(knobId);
    let stickId = null;
    const moveStick = (e) => {
      const rect = base.getBoundingClientRect();
      const max = rect.width / 2;
      let x = (e.clientX - rect.left - max) / max;
      let y = (e.clientY - rect.top - max) / max;
      const len = Math.max(1, Math.hypot(x, y));
      value.x = x / len;
      value.y = y / len;
      knob.style.transform = `translate(${value.x * max * 0.6}px, ${value.y * max * 0.6}px)`;
    };
    const reset = () => {
      stickId = null;
      value.x = 0;
      value.y = 0;
      knob.style.transform = "";
    };
    const release = (e) => {
      if (e.pointerId === stickId) reset();
    };
    base.addEventListener("pointerdown", (e) => {
      stickId = e.pointerId;
      base.setPointerCapture(e.pointerId);
      moveStick(e);
    });
    base.addEventListener("pointermove", (e) => {
      if (e.pointerId === stickId) moveStick(e);
    });
    base.addEventListener("pointerup", release);
    base.addEventListener("pointercancel", release);
    return reset;
  };

  // 左下のスティックは移動、右下のスティックは視点
  const resetMoveStick = setupStick("stick", "knob", stick);
  const resetLookStick = setupStick("lookStick", "lookKnob", lookStick);

  // 画面を指でなぞると見回す
  let look = null;
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (e) => {
    if (!look) look = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, time: performance.now() };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!look || e.pointerId !== look.id || paused) return;
    yaw -= (e.clientX - look.x) * 0.006;
    pitch -= (e.clientY - look.y) * 0.006;
    pitch = Math.max(-1.4, Math.min(1.4, pitch));
    look.x = e.clientX;
    look.y = e.clientY;
  });
  const endLook = (e) => {
    if (look && e.pointerId === look.id) look = null;
  };
  // 画面をポンと押した(ほとんど動かさず、すぐ離した)ときは、球を発射する
  canvas.addEventListener("pointerup", (e) => {
    if (look && e.pointerId === look.id) {
      const moved = Math.hypot(e.clientX - look.startX, e.clientY - look.startY);
      const heldTime = performance.now() - look.time;
      if (moved < 15 && heldTime < 400 && started && !paused && !gameOver) shootGun();
    }
    endLook(e);
  });
  canvas.addEventListener("pointercancel", endLook);

  // 右下のボタン
  const jump = document.getElementById("jumpBtn");
  jump.addEventListener("pointerdown", () => (keys[" "] = true));
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    jump.addEventListener(type, () => (keys[" "] = false));
  }
  document.getElementById("shootBtn").addEventListener("pointerdown", () => {
    if (started && !paused && !gameOver) shootGun();
  });
  // 視点ボタン: 一人称と三人称を切りかえる
  document.getElementById("viewBtn").addEventListener("pointerdown", () => {
    if (started && !paused && !gameOver) toggleView();
  });
  // clickは2本目の指では反応しないので、pointerdownを使う(移動しながらでも押せる)
  document.getElementById("pauseBtn").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    // 一時停止したら、スティックは真ん中にもどす
    resetMoveStick();
    resetLookStick();
    openPause();
  });
}
if (isTouch) setupTouchControls();

const clock = new THREE.Clock();
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (gameOver || !started || paused) {
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
    return;
  }

  // 上下矢印で前後、左右矢印で左右(向いている方向が基準)
  const pressed = (arrow, letter) => keys[arrow] || keys[letter] || keys[letter.toUpperCase()];
  const fwd = (pressed("ArrowUp", "w") ? 1 : 0) - (pressed("ArrowDown", "s") ? 1 : 0);
  const strafe = (pressed("ArrowRight", "d") ? 1 : 0) - (pressed("ArrowLeft", "a") ? 1 : 0);
  // タブレット: 右のスティックをたおした向きに、視点を回す
  if (Math.hypot(lookStick.x, lookStick.y) > LOOK_DEAD) {
    yaw -= lookStick.x * LOOK_SPEED_X * dt;
    pitch = Math.max(-1.4, Math.min(1.4, pitch - lookStick.y * LOOK_SPEED_Y * dt));
  }
  // タブレットのスティックの分も足す
  const moveF = fwd - stick.y;
  const moveS = strafe + stick.x;
  const dx = (-Math.sin(yaw) * moveF + Math.cos(yaw) * moveS) * moveSpeed * dt;
  const dz = (-Math.cos(yaw) * moveF - Math.sin(yaw) * moveS) * moveSpeed * dt;

  player.position.x += dx;
  player.position.z += dz;

  // スペースキーでジャンプ(地面にいる時のみ)
  if (keys[" "] && onGround) {
    vy = JUMP_VELOCITY;
    onGround = false;
  }

  vy -= GRAVITY * dt;
  player.position.y += vy * dt;
  onGround = false;
  if (player.position.y <= PLAYER_H / 2) {
    player.position.y = PLAYER_H / 2;
    vy = 0;
    onGround = true;
  }

  // 壁・箱との当たり判定: めり込みが一番浅い軸方向だけに押し出す
  // (X/Y/Zを別々に押し出す方式だと、斜めに壁へ寄ったときに押し出しが残ってしまい、
  //  それを「上から降りてきて乗った」と誤判定して壁の上に登れてしまうバグがあった)
  const r = PLAYER_W / 2;
  for (const s of solids) {
    const overlapX = Math.min(player.position.x + r, s.maxX) - Math.max(player.position.x - r, s.minX);
    const overlapY = Math.min(player.position.y + PLAYER_H / 2, s.maxY) - Math.max(player.position.y - PLAYER_H / 2, s.minY);
    const overlapZ = Math.min(player.position.z + r, s.maxZ) - Math.max(player.position.z - r, s.minZ);
    if (overlapX <= 0 || overlapY <= 0 || overlapZ <= 0) continue;

    if (overlapX <= overlapY && overlapX <= overlapZ) {
      const center = (s.minX + s.maxX) / 2;
      player.position.x += player.position.x < center ? -overlapX : overlapX;
    } else if (overlapZ <= overlapY) {
      const center = (s.minZ + s.maxZ) / 2;
      player.position.z += player.position.z < center ? -overlapZ : overlapZ;
    } else if (vy > 0) {
      // 頭をぶつけた
      player.position.y = s.minY - PLAYER_H / 2;
      vy = 0;
    } else {
      // 箱の上に着地
      player.position.y = s.maxY + PLAYER_H / 2;
      vy = 0;
      onGround = true;
    }
  }

  // 倒された敵は横に倒れていく
  for (const en of enemies) {
    if (en.alive || en.fall >= 1) continue;
    en.fall = Math.min(en.fall + dt * 2, 1);
    en.mesh.rotation.z = (Math.PI / 2) * en.fall;
    en.mesh.position.y = en.h / 2 - (en.h / 2 - en.w / 2) * en.fall;
  }

  // 回復アイテム: 回りながら浮かぶ。ハートが減っているときに近づくと拾える
  for (let i = healItems.length - 1; i >= 0; i--) {
    const h = healItems[i];
    h.t += dt;
    h.mesh.rotation.y += dt * 2;
    h.mesh.position.y = h.baseY + Math.sin(h.t * 3) * 0.15;
    const d = Math.hypot(h.mesh.position.x - player.position.x, h.mesh.position.z - player.position.z);
    if (d < 1.3 && hearts < maxHearts) {
      hearts++;
      drawHearts();
      scene.remove(h.mesh);
      healItems.splice(i, 1);
      msg.textContent = "ハートを拾った! 回復";
    }
  }

  // 地面の銃: くるくる回り、近づくと拾える(持っている銃はその場に置き換わる)
  for (const gg of groundGuns.slice()) {
    gg.mesh.rotation.y += dt * 1.5;
    const dxg = gg.mesh.position.x - player.position.x;
    const dzg = gg.mesh.position.z - player.position.z;
    const near = Math.hypot(dxg, dzg) < 1.3;
    if (!near) gg.needLeave = false;
    if (!near || gg.needLeave) continue;
    const old = loadedAnswer;
    scene.remove(gg.mesh);
    groundGuns.splice(groundGuns.indexOf(gg), 1);
    if (old !== null) addGroundGun(gg.mesh.position.x, gg.mesh.position.z, old, true);
    holdGun(gg.answer);
  }

  // 生きている敵は動き回り、プレイヤーに向けて撃つ
  const time = clock.elapsedTime;
  for (const en of enemies) {
    if (!en.alive) continue;
    const a = time * ENEMY_PATROL_SPEED + en.phase;
    if (en.dragon) {
      dragonMove(en, dt, time);
    } else if (en.octopus) {
      octopusMove(en, dt, time);
    } else if (en.boss) {
      bossMove(en, dt, a);
      // 牛はプレイヤー(突進中は進む向き)を向き、UFOはくるくる回る
      if (en.cow) {
        const look = en.mode === "charge"
          ? en.dashDir
          : player.position.clone().sub(en.mesh.position);
        en.mesh.rotation.y = Math.atan2(look.x, look.z);
      }
      if (en.ufo) en.mesh.rotation.y += dt * 2;
      // 突進中・ビーム中・スタン中はこの押し出しをしない(壁にぶつかって止まる動きは別で処理している)
      if (en.mode === "patrol" || en.mode === "windup") {
        pushOutOfSolids(en.mesh.position, en.w / 2, en.h, en.baseY);
      }
    } else {
      en.mesh.position.x = en.homeX + Math.cos(a) * en.radius;
      en.mesh.position.z = en.homeZ + Math.sin(a) * en.radius;
      pushOutOfSolids(en.mesh.position, en.w / 2, en.h, en.baseY);
    }
    en.label.position.set(en.mesh.position.x, en.baseY + en.h + en.s, en.mesh.position.z);
    en.bar.sprite.position.set(en.mesh.position.x, en.baseY + en.h + 0.25 * en.s, en.mesh.position.z);

    en.shotTimer -= dt;
    if (en.shotTimer <= 0 && !en.octopus && !en.dragon && (!en.boss || en.mode === "patrol")) {
      en.shotTimer = en.shotInterval;
      if (en.mesh.position.distanceTo(player.position) < ENEMY_SHOT_RANGE) {
        const from = en.mesh.position.clone();
        from.y = en.baseY + en.h * 0.7;
        shoot(from, player.position);
        if (en.boss && !currentDiff.singleShot) {
          // ボスは左右にもう1発ずつ、3方向に撃つ(かんたんは1発だけ)
          const side = new THREE.Vector3(player.position.z - from.z, 0, from.x - player.position.x).normalize();
          for (const k of [-3, 3]) {
            shoot(from, player.position.clone().addScaledVector(side, k));
          }
        }
      }
    }
  }

  updateHazards(dt);
  updateOctopusAttacks(dt);
  updateDragonAttacks(dt);

  // 弾の移動と当たり判定
  invincible = Math.max(0, invincible - dt);
  hitEl.style.opacity = invincible > INVINCIBLE_TIME - 0.3 ? 0.4 : 0;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.mesh.position.addScaledVector(b.vel, dt);
    b.life -= dt;
    const p = b.mesh.position;

    let remove = b.life <= 0 || p.y < 0;
    if (!remove) {
      remove = solids.some((s) => blocksBullet(s) &&
        p.x > s.minX && p.x < s.maxX &&
        p.y > s.minY && p.y < s.maxY &&
        p.z > s.minZ && p.z < s.maxZ
      );
    }
    if (!remove && overlapsPoint(p)) {
      remove = true;
      damagePlayer();
    }
    if (remove) {
      scene.remove(b.mesh);
      bullets.splice(i, 1);
    }
  }

  // プレイヤーの弾: 壁で消え、敵に当たると答えが合うときだけ倒す
  for (let i = playerBullets.length - 1; i >= 0; i--) {
    const b = playerBullets[i];
    b.mesh.position.addScaledVector(b.vel, dt);
    b.life -= dt;
    const p = b.mesh.position;

    let remove = b.life <= 0 || p.y < 0 || solids.some((s) => blocksBullet(s) &&
      p.x > s.minX && p.x < s.maxX &&
      p.y > s.minY && p.y < s.maxY &&
      p.z > s.minZ && p.z < s.maxZ
    );
    if (!remove) {
      for (const en of enemies) {
        if (!en.alive) continue;
        const e = en.mesh.position;
        const reach = en.w / 2 + 0.2;
        if (Math.abs(p.x - e.x) < reach && Math.abs(p.z - e.z) < reach &&
            (en.dragon || en.ufo ? Math.abs(p.y - e.y) < en.h / 2 + 0.2 : p.y > 0 && p.y < en.h)) {
          remove = true;
          if (en.answer === b.answer) {
            en.hp -= playerDamage;
            drawHpBar(en);
            if (en.hp <= 0) defeat(en);
            else {
              msg.textContent = `ヒット! 残り体力 ${en.hp}`;
              // ボスは50削るごとに問題が変わる
              const bossDmgStage = Math.floor((en.maxHp - en.hp) / BOSS_STEP);
              if (en.boss && bossDmgStage > en.stage) {
                en.stage = bossDmgStage;
                if (en.slime) spawnClones(en);
                newBossProblem(en);
                msg.textContent = en.slime
                  ? `スライムが分身した! 問題も変わった! 残り体力 ${en.hp}`
                  : `問題が変わった! 残り体力 ${en.hp}`;
              }
            }
          } else {
            // まちがった銃で撃つと、敵の体力が回復してしまう
            en.hp = Math.min(en.maxHp, en.hp + HEAL_AMOUNT);
            drawHpBar(en);
            msg.textContent = `まちがい! 敵が回復した 体力 ${en.hp}`;
          }
          break;
        }
      }
    }
    if (remove) {
      scene.remove(b.mesh);
      playerBullets.splice(i, 1);
    }
  }

  updateTutorial();

  // カメラの位置: 一人称はプレイヤーの目、三人称は見ている向きの後ろ上
  const eyeY = player.position.y + EYE_OFFSET;
  camera.rotation.set(pitch, yaw, 0);
  if (thirdPerson) {
    const back = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      -Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch)
    );
    camera.position.set(player.position.x, eyeY + 0.6, player.position.z).addScaledVector(back, THIRD_DISTANCE);
    // 外の壁より外に出ないようにする
    camera.position.x = Math.max(-FIELD_X + 0.5, Math.min(FIELD_X - 0.5, camera.position.x));
    camera.position.z = Math.max(-FIELD_Z + 0.5, Math.min(FIELD_Z - 0.5, camera.position.z));
    camera.position.y = Math.max(0.3, camera.position.y);
  } else {
    camera.position.set(player.position.x, eyeY, player.position.z);
  }

  // マリオは三人称のときだけ見える(足元に合わせて、見ている向きに向ける)
  mario.visible = thirdPerson;
  mario.position.set(player.position.x, player.position.y - PLAYER_H / 2, player.position.z);
  mario.rotation.y = yaw;

  // 手に持つ銃は一人称のときだけ表示
  const gunWasVisible = gun.visible;
  if (thirdPerson) gun.visible = false;
  renderer.render(scene, camera);
  gun.visible = gunWasVisible;
  requestAnimationFrame(loop);
}
loop();
