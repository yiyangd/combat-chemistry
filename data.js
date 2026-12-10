/* 战地化学 Combat Chemistry · 物品、配方、实验手册与掉落数据。
   所有化学内容取自中学化学常见知识。爆炸物可以缴获，或用“爆炸配方”（加密配方卡）在合成台直接生产；
   这类配方标记为 secret，游戏不展示任何原料、原理或制作方法。 */
(() => {
  'use strict';

  const pick = list => list[Math.floor(Math.random() * list.length)];
  const fmt = n => {
    if (!Number.isFinite(n)) return String(n);
    const r = Math.round(n * 1000) / 1000;
    return Number.isInteger(r) ? String(r) : String(r);
  };

  /* ---------- 物品 ---------- */
  const ITEMS = {
    // 化学材料
    salt: { name: '食盐', formula: 'NaCl', cat: 'material', value: 2,
      look: '白色透明的小晶粒，放大看是一颗颗小立方体。',
      life: '厨房里的盐。海水晒干就能得到。人体血浆里大约含 0.9% 的 NaCl，所以生理盐水也是 0.9%。',
      where: '林间小屋厨房 · 实验室试剂柜' },
    water: { name: '蒸馏水', formula: 'H₂O', cat: 'material', value: 1,
      look: '无色透明的液体，装在带刻度的塑料瓶里。',
      life: '把水煮沸、再把水蒸气冷凝收集起来就是蒸馏水。它几乎不含离子，导电性很弱。配药、配溶液都要用蒸馏水。',
      where: '实验室 · 小屋冰箱 · 温室' },
    sugar: { name: '白砂糖', formula: 'C₁₂H₂₂O₁₁', cat: 'material', value: 2,
      look: '白色颗粒，或压成方糖。',
      life: '从甘蔗、甜菜里提取的蔗糖。溶在水里不导电（以分子形式溶解）。1 g 糖在体内氧化能放出约 17 kJ 能量。',
      where: '小屋厨房 · 营地物资' },
    caffeine: { name: '咖啡因', formula: 'C₈H₁₀N₄O₂', cat: 'material', value: 4,
      look: '纯品是白色针状晶体；生活中最常见的来源是咖啡豆和茶叶。',
      life: '一杯咖啡约含 80–100 mg 咖啡因。它会阻断让人犯困的“腺苷”信号，所以提神。成年人每天不宜超过 400 mg，青少年更要少。',
      where: '小屋厨房 · 营地帐篷' },
    copper: { name: '铜线', formula: 'Cu', cat: 'material', value: 3,
      look: '紫红色金属光泽，很软、延展性好，常被拉成电线。',
      life: '电线里的红色金属芯、铜锅、铜钥匙。铜在潮湿空气里会慢慢长出绿色的“铜绿”。',
      where: '泵站零件架 · 小屋储物间' },
    zinc: { name: '锌块', formula: 'Zn', cat: 'material', value: 3,
      look: '银白色、略带蓝灰色的金属。',
      life: '干电池的外壳就是锌筒；“白铁皮”是镀了锌的铁，用来防锈。铜和锌熔在一起就是黄铜。',
      where: '泵站 · 拆旧电池' },
    lead: { name: '铅坠', formula: 'Pb', cat: 'material', value: 3,
      look: '暗灰色、很重、很软的金属，指甲就能划出痕。',
      life: '钓鱼用的铅坠、老式汽车蓄电池的电极。铅密度大（11.3 g/cm³），但有毒，很多用途正在被替代。',
      where: '小屋钓具 · 码头 · 泵站旧水管' },
    magnesium: { name: '镁条', formula: 'Mg', cat: 'material', value: 5,
      look: '银白色的轻金属，常做成细长的镁条或镁棒。',
      life: '户外打火棒里有镁。镁燃烧发出耀眼白光，老式照相闪光灯就用镁粉。水管和储水罐上的“牺牲阳极”也常用镁。',
      where: '泵站（牺牲阳极）· 实验室金属柜' },
    ln2: { name: '液氮', formula: 'N₂(l)', cat: 'material', value: 6,
      look: '无色透明的液体，不停冒白雾，装在双层真空的杜瓦瓶里。白雾是空气里的水蒸气被冻成的小水滴。',
      life: '沸点 −196 °C。医院用它做冷冻治疗，“液氮冰淇淋”也用它急速冷冻。碰到皮肤会冻伤。',
      where: '实验室危险品储藏室、泵站控制室（蓝色门禁卡）里的液氮储存罐；士兵和小队长的盒子里也常有' },
    ethanol: { name: '酒精', formula: 'C₂H₅OH', cat: 'material', value: 3,
      look: '无色透明、易挥发、有酒味的液体（这瓶浓度 95%）。',
      life: '白酒的主要成分；医用酒精（75%）用来消毒；酒精灯的燃料。非常易燃。',
      where: '实验室试剂柜 · 小屋储物间' },
    bleach: { name: '84消毒液', formula: 'NaClO', cat: 'material', value: 2,
      look: '淡黄绿色的液体，有刺激性的“泳池味”。',
      life: '家用消毒、漂白衣服。有效成分是次氯酸钠，同时含有氯化钠。⚠ 千万不能和洁厕灵、白醋等酸性物质混用——会放出有毒的氯气。',
      where: '小屋卫生间 · 温室' },
    vinegar: { name: '白醋', formula: 'CH₃COOH', cat: 'material', value: 1,
      look: '无色透明液体，有酸味。',
      life: '食醋里含 3%–5% 的醋酸。白醋可以除水垢：醋酸和水垢里的碳酸钙反应，放出二氧化碳。',
      where: '小屋厨房' },
    ammonia: { name: '氨水', formula: 'NH₃·H₂O', cat: 'material', value: 2,
      look: '无色液体，有强烈的刺激性气味。',
      life: '氨气极易溶于水，溶液就是氨水。一些玻璃清洁剂和化肥里有它。',
      where: '温室化肥柜 · 实验室' },
    hcl: { name: '盐酸', formula: 'HCl', cat: 'material', value: 2,
      look: '无色液体。浓盐酸打开瓶盖会冒“白雾”——挥发的 HCl 遇到水蒸气形成的盐酸小液滴。',
      life: '洁厕灵的主要成分就是盐酸。我们的胃液里也有盐酸（pH 约 1.5–3.5），帮助消化食物。',
      where: '小屋卫生间 · 实验室试剂柜' },
    aluminum: { name: '铝箔', formula: 'Al', cat: 'material', value: 3,
      look: '银白色、很轻的金属，压薄就是厨房用的锡纸。',
      life: '铝比铁活泼，却不容易“生锈”：表面会形成一层致密的氧化铝薄膜保护里面。易拉罐、门窗框都是铝做的。',
      where: '小屋厨房 · 营地 · 实验室金属柜' },
    rust: { name: '铁锈', formula: 'Fe₂O₃', cat: 'material', value: 1,
      look: '红褐色、疏松的粉末或锈皮。',
      life: '铁同时接触氧气和水就会生锈。红砖、赭石颜料的红色也来自氧化铁。',
      where: '泵站旧管道 · 温室工具' },
    h2o2: { name: '双氧水', formula: 'H₂O₂', cat: 'material', value: 3,
      look: '无色液体，装在避光的棕色瓶里——见光容易分解。',
      life: '医用 3% 双氧水冲洗伤口会冒泡：伤口里的过氧化氢酶让它分解出氧气。',
      where: '实验室 · 小屋卫生间' },
    mno2: { name: '二氧化锰', formula: 'MnO₂', cat: 'material', value: 2,
      look: '黑色粉末。',
      life: '拆开旧干电池，里面那团黑色糊状物主要就是二氧化锰。它是实验室制氧气的催化剂。',
      where: '拆旧电池 · 实验室试剂柜' },
    carbon: { name: '木炭', formula: 'C', cat: 'material', value: 2,
      look: '黑色、多孔、很轻的固体，掰开有光泽的断面。',
      life: '木头在缺氧时加热（不完全燃烧）留下的就是木炭。烧烤用炭、冰箱除味的活性炭、铅笔芯里的石墨，都是碳。',
      where: '被烧过的树 · 拆旧电池（石墨棒）· 小屋柴房' },
    epinephrine: { name: '肾上腺素原液', formula: 'C₉H₁₃NO₃', cat: 'material', value: 8,
      look: '无色透明的注射液，封在玻璃安瓿瓶里，浓度 10 mg/mL。怕光、怕氧化，变成粉红色就失效了。',
      life: '人紧张、害怕时，肾上腺会分泌肾上腺素：心跳加快、呼吸道扩张。医院用它抢救过敏性休克和心脏骤停。',
      where: '实验室药品冷柜 · 沉船' },
    ceramic: { name: '氧化铝陶瓷片', formula: 'Al₂O₃', cat: 'material', value: 5,
      look: '一摞白色的小六角形瓷片，又硬又脆，敲起来声音清脆。',
      life: '氧化铝陶瓷硬度很高（仅次于金刚石和碳化硅），防弹插板的迎弹面、火花塞、陶瓷刀都用它。子弹打上去，陶瓷会把弹头撞碎、磨钝，自己也碎掉一块。',
      where: '实验室 · 泵站 · 零件柜 · 军营保险箱 · 士兵（少见）' },
    aramid: { name: '芳纶纤维', formula: '(C₁₄H₁₀N₂O₂)ₙ', cat: 'material', value: 6,
      look: '金黄色的纤维布，摸起来像结实的帆布。',
      life: '芳纶（凯夫拉）用来做防弹衣、消防服、手机壳。同样重量下强度约是钢的 5 倍。',
      where: '军营帐篷 · 士兵身上' },
    battery: { name: '旧干电池', formula: 'Zn/MnO₂', cat: 'material', value: 2,
      look: '圆柱形，外面包着一层纸皮或塑料皮。',
      life: '锌锰干电池：锌筒做负极，中间的石墨棒做正极，里面填着二氧化锰和氯化铵糊。可以在工作台拆解回收。',
      where: '小屋 · 泵站 · 营地 · 码头' },
    // 贵重物品
    polycarb: { name: '聚碳酸酯板', formula: '(C₁₆H₁₄O₃)ₙ', cat: 'material', value: 4,
      look: '一块透明的硬塑料板，边上还留着温室顶棚的螺丝孔；使劲弯也不会碎。',
      life: '温室的透明顶棚、护目镜、头盔面罩、光盘都是聚碳酸酯（PC）做的：透明、很韧，被砸只会凹进去，不会像普通玻璃那样碎成尖片。防弹玻璃最里面的那一层就是它。',
      where: '温室 · 工具棚 · 营地柜子' },
    gold: { name: '金币', formula: 'Au', cat: 'valuable', value: 14,
      look: '金黄色，放在水底几百年还是亮闪闪的。',
      life: '金非常不活泼，不和氧气、水反应，所以沉船里的金币不会生锈。',
      where: '湖底沉船' },
    silver: { name: '银杯', formula: 'Ag', cat: 'valuable', value: 9,
      look: '银白色，放久了表面会发黑。',
      life: '银会和空气中微量的硫化氢反应，生成黑色的硫化银 Ag₂S，所以老银器会发黑。',
      where: '湖底沉船 · 小屋卧室' },
    bronze: { name: '古铜币', formula: 'Cu₂(OH)₂CO₃', cat: 'valuable', value: 6,
      look: '铜币表面长了一层绿色的锈。',
      life: '这层绿锈叫铜绿（碱式碳酸铜），是铜和氧气、水、二氧化碳一起作用慢慢生成的。',
      where: '湖底沉船' },
    // 弹药
    ammo_normal: { name: '普通弹', formula: '黄铜 + Pb', cat: 'ammo', value: 0, perUnit: true, color: '#ffd45c',
      look: '黄铜弹壳，铅芯外包铜皮。金黄色曳光。', life: '弹壳用黄铜（约 70% 铜 + 30% 锌），铅芯密度大，飞得稳。', where: '弹药箱 · 士兵 · 工作台合成' },
    ammo_incendiary: { name: '燃烧弹', formula: 'Mg', cat: 'ammo', value: 0, perUnit: true, color: '#ff6a2a',
      look: '弹头涂成红色，里面装着镁粉。橙红色曳光。', life: '镁被撞击加热后剧烈燃烧（2Mg + O₂ → 2MgO，放出大量热），打进目标后持续灼伤，打到树上还能点燃树木。', where: '弹药箱（少）· 工作台合成' },
    ammo_freeze: { name: '冰冻弹', formula: 'N₂(l)', cat: 'ammo', value: 0, perUnit: true, color: '#78e8ff',
      look: '弹头涂成青色，封着少量液氮。青蓝色曳光。', life: '液氮（−196 °C）瞬间气化吸热，造成持续冻伤，让目标动作变慢。', where: '工作台合成 · 泵站控制室' },
    // 投掷物
    frag: { name: '破片手雷', formula: '军用', cat: 'throwable', value: 5,
      look: '橄榄绿的金属外壳，拉环保险。', life: '军用物资：可以从士兵和军营缴获，也可以用“爆炸配方”在合成台直接生产（工艺保密）。', where: '军营 · 士兵 · 爆炸配方' },
    smoke: { name: '烟雾弹', formula: 'NH₄Cl', cat: 'throwable', value: 3,
      look: '灰色圆罐，放出浓浓的白烟。', life: '氨气和氯化氢相遇生成氯化铵白烟。烟里的人看不到外面，外面也看不到里面。', where: '工作台合成 · 士兵' },
    molotov: { name: '燃烧瓶', formula: 'C₂H₅OH', cat: 'throwable', value: 3,
      look: '装着酒精、塞着布条的玻璃瓶。', life: '瓶子摔碎后酒精铺开燃烧，能点燃敌人和树木，但烧不着木屋。', where: '工作台合成' },
    chlorine: { name: '氯气弹', formula: 'Cl₂', cat: 'throwable', value: 4,
      look: '黄绿色标记的密封罐。', life: '84 消毒液遇酸放出氯气——这正是现实中不能混用清洁剂的原因。', where: '工作台合成' },
    flashbang: { name: '闪光震撼弹', formula: 'Mg', cat: 'throwable', value: 4,
      look: '灰色小铁罐，罐身开着一圈小孔，顶上是拉环和保险片。',
      life: '罐里装的就是燃烧弹里的镁粉。保险片松开 1.5 秒后，镁粉在密闭的小铁罐里一瞬间烧完，放出大量的热：罐里的空气来不及跑出去，被急剧加热、猛烈膨胀，压强一下子升高，从小孔冲出去时“砰”地一声巨响，同时闪一道白光。它不会炸出破片，靠巨响把人震懵：耳鸣、短暂听不见、手发抖。',
      where: '工作台合成 · 军营 · 小队长' },
    freezeNade: { name: '液氮冰冻弹', formula: 'N₂(l)', cat: 'throwable', value: 4,
      look: '白蓝相间的保温罐，外壁挂着霜。', life: '液氮（−196 °C）一泼到地上就剧烈气化、大量吸热，把地面连同空气里的水汽冻成一层冰。站在冰面上，脚和腿很快冻伤，身上从脚往上慢慢结一层白霜，人越来越僵，最后被冻得动不了。', where: '工作台合成' },
    ammoniaNade: { name: '氨气干扰弹', formula: 'NH₃', cat: 'throwable', value: 3,
      look: '白色小罐，装着氯化铵和熟石灰。', life: '干扰兵的装备：铵盐和碱反应放出刺激性的氨气，让人呛咳、跑不动。', where: '干扰兵身上' },
    // 医疗与补给
    electrolyte: { name: '电解质水', formula: 'NaCl + 糖 + H₂O', cat: 'med', value: 3,
      look: '透明塑料瓶，橙色瓶盖，蓝色标签上画着一滴水。', life: '出汗时丢的不只是水，还有钠离子。电解质水里的钠和糖一起被小肠吸收，补水比只喝白水快。它不是药，治不了伤口。', where: '工作台合成 · 冰箱 · 补给箱' },
    medkit: { name: '急救包', formula: '75% 酒精', cat: 'med', value: 4,
      look: '白色小包，里面有 75% 酒精棉、纱布和绷带。', life: '先消毒、再压住伤口包扎止血。每个急救包有 100 点耐久：回了多少血，就用掉多少耐久。包扎要花时间，人得慢下来；它不能灭火。', where: '工作台合成 · 药品柜' },
    energy: { name: '能量饮料', formula: '糖 + 咖啡因', cat: 'med', value: 3,
      look: '银色易拉罐，没有任何口味。', life: '只有水、糖、咖啡因和一点盐。咖啡因让人暂时不觉得累，但没有真的恢复体力；劲儿过了会更累。', where: '工作台合成 · 冰箱 · 士兵' },
    adrenaline: { name: '肾上腺素笔', formula: '1 mg/mL', cat: 'med', value: 6,
      look: '黄色注射笔，蓝色安全帽。', life: '稀释到 1 mg/mL 的肾上腺素：心跳加快、把肝糖原变成血糖，让人瞬间有力气、不太觉得疼。它治不了伤；药效过后会心慌手抖。', where: '工作台合成 · 保险箱' },
    // 工具
    thermite: { name: '铝热剂', formula: 'Al + Fe₂O₃', cat: 'tool', value: 4,
      look: '小铁罐，装着银灰和红褐混合的粉末，插着一根镁条引燃。', life: '铝热反应放出的热能把锁熔穿。', where: '工作台合成' },
    c4: { name: '爆破炸药', formula: '军用', cat: 'tool', value: 6,
      look: '土黄色的药块，带红色指示灯和引信。', life: '军用物资：可以缴获，也可以用“爆炸配方”在合成台直接生产（工艺保密）。放在锁旁点燃引信，快跑。', where: '军营保险箱 · 士兵 · 爆炸配方' },
    blueprint: { name: '爆炸配方', formula: '加密', cat: 'tool', value: 6,
      look: '一张黑色的军用加密配方卡，盖着红色“机密”章，里面嵌着芯片。',
      life: '游戏设定：插进基地工作台或背包里的便携合成台，就能直接生产 1 颗破片手雷或 1 块爆破炸药。制作工艺是保密的，游戏里不显示；每张只能用一次。',
      where: '巡逻队长 · 军营保险箱 · 弹药箱 · 士兵（少见）' },
    oxygen: { name: '氧气罐', formula: 'O₂', cat: 'tool', value: 4,
      look: '黄色潜水气瓶，黑色阀门。', life: '带上它可以在水下待 120 秒；不带只能憋气 30 秒。', where: '码头潜水小屋 · 工作台充氧' },
    strobe: { name: '战术频闪灯', formula: 'LED + Zn/MnO₂', cat: 'tool', value: 4,
      look: '装在盾牌左上角的小方灯，铝箔反光碗，后面接着一节干电池。',
      life: '干电池放电（锌失去电子）点亮 LED，铝箔把光聚成一束；每秒闪十几次的强光让人眼来不及适应，看不清东西。装在盾牌上，举盾时按右键开灯。',
      where: '工作台合成（旧干电池 + 铜线 + 铝箔）' },
    shield: { name: '防弹盾牌', formula: '芳纶 + 聚碳酸酯', cat: 'armor', value: 0,
      look: '一人高的深绿色盾牌，上面开着一个小观察窗，中间一条白色反光条；挨过的子弹会在上面留下一个个弹坑。',
      life: '盾身是几十层芳纶纤维压成的硬板，子弹打不穿、也打不烂，只会留下弹坑；观察窗是聚碳酸酯防弹玻璃（25 点耐久），打碎以后窗口就空了，打到那里的子弹会直接穿过来——但盾牌照样能用。观察窗用“观察窗修复包”修。跑动时盾牌挎在左臂上，护住身体左侧。',
      where: '基地自带一面，在“防护与维修”里选择带不带' },
    gasmask: { name: '防毒面具', formula: '活性炭', cat: 'tool', value: 5,
      look: '橡胶面罩，前面拧着一个装活性炭的圆形滤罐。', life: '活性炭的小孔会吸附毒气分子。', where: '工作台合成' },
    glasskit: { name: '观察窗修复包', formula: '聚碳酸酯 PC', cat: 'med', value: 5,
      look: '透明袋子里装着一块切好的聚碳酸酯窗片、一圈黑色橡胶密封条和一把小螺丝刀。',
      life: '盾牌的观察窗是聚碳酸酯防弹玻璃：子弹打上去，它会凹陷、发白、开裂，把冲击吸收掉。修的时候拧开窗框，抠掉打裂的旧窗片，压进新窗片，再把密封条按紧。每个修复包有 25 点耐久（正好一整块窗）：修了多少，就用掉多少。',
      where: '工作台合成（聚碳酸酯板）· 营地储物箱' },
    armorkit: { name: '护甲维修包', formula: 'Al₂O₃ 陶瓷 + 芳纶', cat: 'med', value: 6,
      look: '黄色小工具包：一排白色氧化铝陶瓷片、几块金黄色芳纶补片、一管环氧胶。', life: '陶瓷 + 凯夫拉的复合防弹层：外面的陶瓷片把子弹撞碎、磨钝，里面的芳纶纤维把碎片和剩下的冲击“兜住”。维修就是把打碎的陶瓷片换掉、再用环氧胶压上新的芳纶补片。每个维修包有 50 点耐久：修了多少护甲，就用掉多少耐久。', where: '工作台合成 · 保险箱 · 小队长' },
    // 门禁卡
    card_lab: { name: '实验室门禁卡', formula: '红卡', cat: 'key', value: 0,
      look: '红色门禁卡。', life: '打开实验室危险品储藏室。巡逻队长随身携带。', where: '实验室巡逻队长' },
    card_pump: { name: '泵站控制室卡', formula: '蓝卡', cat: 'key', value: 0,
      look: '蓝色门禁卡。', life: '打开泵站控制室。泵站巡逻队长随身携带。', where: '泵站巡逻队长' },
  };
  for (const [id, item] of Object.entries(ITEMS)) item.id = id;

  const CATS = {
    material: '化学材料', valuable: '贵重物品', ammo: '弹药', throwable: '投掷物',
    med: '医疗与补给', tool: '工具', armor: '防护', key: '门禁卡'
  };

  /* ---------- 战斗数据 ---------- */
  const AMMO = {
    normal: { item: 'ammo_normal', name: '普通弹', short: '普通', color: '#ffd45c', glow: '#fff0a8', damage: 16 },
    incendiary: { item: 'ammo_incendiary', name: '燃烧弹', short: '燃烧', color: '#ff6a2a', glow: '#ffb070', damage: 12, ignite: 0.4 },
    freeze: { item: 'ammo_freeze', name: '冰冻弹', short: '冰冻', color: '#78e8ff', glow: '#d6fbff', damage: 11, chill: 1 },
  };
  const AMMO_ORDER = ['normal', 'incendiary', 'freeze'];

  const THROWS = {
    frag: { name: '破片手雷', color: '#6f8a4a', fuse: 3, radius: 64, damage: 90 },
    smoke: { name: '烟雾弹', color: '#d8dcd6', radius: 74, duration: 14 },
    flashbang: { name: '闪光震撼弹', color: '#e8eef0', radius: 80, fuse: 1.5, daze: 6 },
    molotov: { name: '燃烧瓶', color: '#ff8a3a', radius: 46, duration: 8 },
    chlorine: { name: '氯气弹', color: '#c6e05a', radius: 66, duration: 11, dps: 8 },
    freezeNade: { name: '液氮冰冻弹', color: '#a8f0ff', radius: 60, duration: 10, dps: 8, freezeAt: 50, lock: 5, shock: .6 },   // 冰面 10 秒；站在上面每秒掉 8 血、身上慢慢结霜，掉到 50 结满全身：冻住 5 秒（普通士兵直接冻死）
    ammoniaNade: { name: '氨气干扰弹', color: '#e8f0f6', radius: 58, duration: 8 },
  };
  const THROW_ORDER = ['frag', 'smoke', 'flashbang', 'molotov', 'chlorine', 'freezeNade', 'ammoniaNade'];

  const MEDS = {
    electrolyte: { key: '1', effect: '补水：20 秒内体力慢慢回升（每秒 +4，跑动时也在恢复）；不能治伤' },
    medkit: { key: '2', effect: '包扎：每秒恢复 20 生命，掉了多少补多少，回多少血就用掉多少耐久（每个 100 点）；包扎时走得慢，可以随时取消，开枪或翻滚会打断' },
    energy: { key: '3', effect: '30 秒内体力条不会往下掉（并不恢复体力）；药效过后体力掉到 20' },
    armorkit: { key: '5', effect: '修头盔或护甲：按 2 打开列表，鼠标中键选“头盔”或“护甲”，左键开始修；每秒修 25 点，缺多少修多少，修多少就用掉多少耐久（每个 50 点）；开枪或翻滚会打断' },
    glasskit: { key: '6', effect: '修盾牌的观察窗：每秒修 10 点，缺多少修多少，修多少就用掉多少耐久（每个 25 点）；修的时候盾牌立在身前，开枪、翻滚、换武器或趴下会打断' },
    adrenaline: { key: '4', effect: '体力 +50；12 秒内体力不会下降、移速 +15%、痛感减轻（受伤 −20%）；药效过后手抖 6 秒，射击变散' },
  };
  const MED_ORDER = ['electrolyte', 'medkit', 'energy', 'adrenaline', 'armorkit', 'glasskit'];
  // 有耐久的物品（点数）；头盔和护甲的最大耐久
  const DUR = { medkit: 100, armorkit: 50, glasskit: 25 };
  const ARMOR_MAX = { helmet: 50, vest: 50 };

  const EFFECT = {
    shield: '按 4 在武器列表里选拿法（选 M16 就把盾牌背到背上）：只拿盾牌（挡得更宽，左键肘击，把敌人撞倒 2 秒，撞 5 下放倒）或盾牌 + M16（只拿盾牌时再点一下盾牌或 M16，或在盾牌卡上点右键；开镜或开枪时盾牌往左斜，头不一定护得住）。盾身打不烂，子弹打上去只留弹坑；观察窗有 25 点耐久，约五分之一的子弹打在窗上，窗碎了窗口就空了，打到那里的子弹会穿过来。举起时挡正面（两侧各约 65°），走得慢、不能翻滚；举着盾按 Shift 跑起来，盾牌挎到左臂上，护住身体左侧；背在背上时护住正后方。可以交给林栎用',
    strobe: '装在盾牌上（按 Y 改装，可以装上或拆下）：举盾时按 L 或鼠标右键，频闪 1.2 秒，正前方约 190 像素内的敌人被晃得看不清 2–4.5 秒——开枪乱打，还可能打到自己人；冷却 6 秒',
    ammo_normal: '伤害 16 · 金黄色曳光',
    ammo_incendiary: '伤害 12 · 打中后 3 秒持续灼伤（每秒 6）· 不会让人着火 · 能点燃树木 · 橙红色曳光',
    ammo_freeze: '伤害 11 · 打中后 3 秒持续冻伤（每秒 4）并减速 45% · 青蓝色曳光',
    frag: 'G 拉开拉环（拉环插回去就安全）；按住左键松开保险片，3 秒后爆炸——手里攥着不扔也会炸；松开左键扔出。近处吃冲击波和破片，远一点会被破片打中',
    flashbang: '拉环 + 保险片，松开 1.5 秒后一声巨响、闪一道白光（没有破片）：范围内的人耳鸣、短暂听不见，开枪和投掷不稳，用东西变慢，大约 6 秒（越近越久）；看得见它的敌人眼前一白、抬手挡眼睛，又看不见又听不见时会乱开枪、打到自己人，缓过来后会一起冲你开火',
    smoke: 'G 拉开拉环；松开保险片扔出去，一路冒烟、落地成一片白色烟幕 14 秒（不会爆炸），烟里只能看清身边一小段',
    molotov: '火焰 8 秒，点燃敌人和树木（木屋烧不着）',
    chlorine: '黄绿色毒气 11 秒，持续伤害（戴防毒面具可减免）',
    freezeNade: '液氮把地面冻成一片冰面（约 10 秒）：站在上面一直冻伤掉血（每秒 8）、走得慢，身上从脚往上慢慢结一层偏白的霜，越结越僵；生命掉到 50 时全身结满——你和林栎、小队长被冻住 5 秒（你按住方向键能挣开得快一些），普通士兵直接冻死、变成盒子；冰面还能把火灭掉',
    ammoniaNade: '刺激性氨气 8 秒：敌人变慢、打不准',
    electrolyte: MEDS.electrolyte.effect, medkit: MEDS.medkit.effect, energy: MEDS.energy.effect, adrenaline: MEDS.adrenaline.effect, armorkit: MEDS.armorkit.effect, glasskit: MEDS.glasskit.effect,
    thermite: '把锁慢慢熔穿（约 5 秒），声音小，水下也能用',
    c4: '放在锁旁点燃引信，4 秒后爆炸，箱子炸出一个洞（响声大，离远点）',
    oxygen: '水下可以呼吸 120 秒',
    blueprint: '插进合成台，直接生产 1 颗破片手雷或 1 块爆破炸药（工艺保密，一次性）',
    gasmask: '按 Q 戴上 / 摘下（扣到脸上、拉好绑带要 1 秒多）。只有戴在头上才有用：氯气伤害减少 95%，氨气几乎不呛人',
  };

  /* ---------- 配方与实验手册 ---------- */
  const R = (id, data) => ({ id, ...data });
  const RECIPES = [
    R('electrolyte', {
      group: '医疗', out: { electrolyte: 2 }, inputs: { salt: 1, sugar: 1, water: 2 },
      principle: '大量出汗会同时丢掉水和钠离子（Na⁺）。只喝白水会把体液冲淡；电解质水里有钠也有糖，小肠吸收钠的时候会顺带把葡萄糖和水一起“拉”进身体，补水更快。世界卫生组织的口服补液盐（低渗配方）每升含 NaCl 2.6 g、葡萄糖 13.5 g，另有氯化钾和柠檬酸钠。我们用食盐、白砂糖和蒸馏水配一个简化版：每升 2.6 g 盐、13.5 g 糖。',
      equation: 'm(溶质) = 质量浓度 ρ × V(溶液)',
      life: '运动饮料、药店卖的口服补液盐都是这个道理。腹泻、中暑或者大量出汗以后，喝它比只喝白水好。注意：糖和盐不是越多越好，太浓反而会把身体里的水“吸”到肠道里。',
      example: { q: '按每升 2.6 g NaCl、13.5 g 糖，配制 500 mL 电解质水，各需要多少克？',
        steps: ['500 mL = 0.5 L', 'm(NaCl) = 2.6 g/L × 0.5 L = 1.3 g', 'm(糖) = 13.5 g/L × 0.5 L = 6.75 g', '称好后用蒸馏水溶解，再加水到 500 mL'], a: 'NaCl 1.3 g，糖 6.75 g' },
      exercise() {
        const v = pick([200, 250, 400, 600, 750, 1500, 2000]);
        if (Math.random() < 0.5) {
          return { q: `按每升 2.6 g NaCl 配制 ${v} mL 电解质水，需要多少克 NaCl？`, answer: v / 1000 * 2.6, unit: 'g',
            steps: [`${v} mL = ${fmt(v / 1000)} L`, `m = 2.6 g/L × ${fmt(v / 1000)} L = ${fmt(v / 1000 * 2.6)} g`] };
        }
        return { q: `按每升 13.5 g 糖配制 ${v} mL 电解质水，需要多少克糖？`, answer: v / 1000 * 13.5, unit: 'g',
          steps: [`${v} mL = ${fmt(v / 1000)} L`, `m = 13.5 g/L × ${fmt(v / 1000)} L = ${fmt(v / 1000 * 13.5)} g`] };
      } }),
    R('medkit', {
      group: '医疗', out: { medkit: 1 }, inputs: { ethanol: 1, water: 1 },
      principle: '75%（体积分数）的酒精消毒效果最好：浓度太高，会让细菌表面的蛋白质瞬间凝固成一层“保护壳”，酒精反而渗不进去；浓度太低又杀不死细菌。稀释前后，纯酒精的体积不变。',
      equation: 'c₁V₁ = c₂V₂（稀释前后溶质的量不变）',
      life: '打针前护士擦的就是 75% 医用酒精。95% 的酒精一般用来点酒精灯。',
      safety: '酒精易燃，消毒时远离明火。',
      example: { q: '用 95% 的酒精配制 190 mL 75% 的酒精，需要 95% 酒精多少 mL？',
        steps: ['95% × V₁ = 75% × 190 mL', 'V₁ = 75 × 190 ÷ 95 = 150 mL', '量取 150 mL 95% 酒精，加蒸馏水到 190 mL'], a: '150 mL' },
      exercise() {
        const v = pick([95, 190, 285, 380, 475, 570]);
        return { q: `用 95% 的酒精配制 ${v} mL 75% 的消毒酒精，需要 95% 酒精多少 mL？`, answer: v * 75 / 95, unit: 'mL',
          steps: [`95% × V₁ = 75% × ${v} mL`, `V₁ = 75 × ${v} ÷ 95 = ${fmt(v * 75 / 95)} mL`] };
      } }),
    R('energy', {
      group: '医疗', out: { energy: 2 }, inputs: { water: 1, sugar: 1, caffeine: 1 },
      principle: '能量饮料的“能量”来自糖：糖在体内被氧化，放出能量。“提神”来自咖啡因：它挡住大脑里感受疲劳的腺苷受体，让人暂时不觉得累——但累并没有消失。等咖啡因被代谢掉、血糖先升后降，疲劳会一下子回来（俗称“能量崩溃”）。我们这瓶没有任何口味，只有水、糖、咖啡因和一点盐。',
      equation: 'C₁₂H₂₂O₁₁ + 12O₂ → 12CO₂ + 11H₂O（糖在体内氧化放能）',
      life: '常见能量饮料 250 mL 约含咖啡因 80 mg、糖 27 g。成年人每天咖啡因不宜超过 400 mg，青少年更要少喝。',
      example: { q: '一罐 250 mL 的饮料，咖啡因浓度是 32 mg/100 mL，一罐含多少 mg 咖啡因？',
        steps: ['m = 32 mg/100 mL × 250 mL', 'm = 80 mg'], a: '80 mg' },
      exercise() {
        const v = pick([200, 330, 355, 400, 500, 600]);
        if (Math.random() < 0.5) {
          return { q: `配一瓶 ${v} mL 的能量饮料，咖啡因浓度 32 mg/100 mL，需要多少 mg 咖啡因？`, answer: v * 0.32, unit: 'mg',
            steps: [`m = 32 mg/100 mL × ${v} mL`, `m = ${fmt(v * 0.32)} mg`] };
        }
        return { q: `配一瓶 ${v} mL 的能量饮料，含糖 11 g/100 mL，需要多少 g 糖？`, answer: v * 0.11, unit: 'g',
          steps: [`m = 11 g/100 mL × ${v} mL`, `m = ${fmt(v * 0.11)} g`] };
      } }),
    R('adrenaline', {
      group: '医疗', out: { adrenaline: 2 }, inputs: { epinephrine: 1, water: 1 },
      principle: '肾上腺素（C₉H₁₃NO₃）是人体自己分泌的激素：心跳加快、血管收缩、呼吸道扩张，肝脏把肝糖原分解成葡萄糖，让人瞬间进入“战斗或逃跑”状态，也没那么觉得疼。它不会治好伤口，药效过后常会心慌、手抖。原液是 10 mg/mL，要用注射用水（无菌蒸馏水）稀释到 1 mg/mL 才能装进注射笔；医院也常用 0.9% 的生理盐水稀释。',
      equation: 'c₁V₁ = c₂V₂ → 10 mg/mL × V₁ = 1 mg/mL × V₂',
      life: '过敏急救笔每支注射约 0.3 mg；医院抢救心脏骤停也会用肾上腺素。现实中药品只能在医生指导下使用。',
      example: { q: '要得到 5 mL 浓度 1 mg/mL 的注射液，需要 10 mg/mL 的原液多少 mL？',
        steps: ['10 mg/mL × V₁ = 1 mg/mL × 5 mL', 'V₁ = 0.5 mL', '再加注射用水 5 − 0.5 = 4.5 mL'], a: '0.5 mL' },
      exercise() {
        const v = pick([2, 3, 4, 6, 8, 10, 12]);
        if (Math.random() < 0.5) {
          return { q: `要得到 ${v} mL 浓度 1 mg/mL 的注射液，需要 10 mg/mL 原液多少 mL？`, answer: v / 10, unit: 'mL',
            steps: [`10 × V₁ = 1 × ${v}`, `V₁ = ${fmt(v / 10)} mL`] };
        }
        return { q: `要得到 ${v} mL 浓度 1 mg/mL 的注射液，取了 10 mg/mL 原液 ${fmt(v / 10)} mL，还要加注射用水多少 mL？`, answer: v - v / 10, unit: 'mL',
          steps: [`总体积 ${v} mL − 原液 ${fmt(v / 10)} mL`, `= ${fmt(v - v / 10)} mL 注射用水`] };
      } }),
    R('oxygen', {
      group: '补给', out: { oxygen: 1 }, inputs: { h2o2: 2 }, catalyst: { mno2: 1 },
      principle: '过氧化氢在二氧化锰的催化下迅速分解，放出氧气。催化剂 MnO₂ 反应前后质量和化学性质都不变——合成时要有它在场，但它不会被消耗。',
      equation: '2H₂O₂ —MnO₂→ 2H₂O + O₂↑',
      life: '医用双氧水冲伤口冒泡，是伤口里的过氧化氢酶在催化。潜水员背的气瓶里装的是压缩空气。',
      example: { q: '68 g H₂O₂ 完全分解，生成多少 g O₂？',
        steps: ['M(H₂O₂) = 34 g/mol，n = 68 ÷ 34 = 2 mol', '2 mol H₂O₂ → 1 mol O₂', 'm(O₂) = 1 mol × 32 g/mol = 32 g'], a: '32 g' },
      exercise() {
        const m = pick([17, 34, 51, 85, 102, 136]);
        return { q: `${m} g H₂O₂ 完全分解，生成多少 g O₂？（H=1，O=16）`, answer: m * 16 / 34, unit: 'g',
          steps: [`n(H₂O₂) = ${m} ÷ 34 = ${fmt(m / 34)} mol`, `n(O₂) = ${fmt(m / 34)} ÷ 2 = ${fmt(m / 68)} mol`, `m(O₂) = ${fmt(m / 68)} × 32 = ${fmt(m * 16 / 34)} g`] };
      } }),
    R('ammo_normal', {
      group: '弹药', out: { ammo_normal: 30 }, inputs: { copper: 1, zinc: 1, lead: 1 },
      principle: '一发子弹 = 弹壳 + 弹头 + 发射药 + 底火。弹壳用黄铜——约 70% 铜和 30% 锌的合金，耐腐蚀，开火时受热膨胀能密封枪膛。弹头是铅芯外面包一层铜皮，铅密度大，飞得稳。（发射药和底火由基地军需提供，你负责按比例配好黄铜和弹芯。）',
      equation: '黄铜：w(Cu) = 70%，w(Zn) = 30%（质量分数）',
      life: '水龙头、钥匙、小号和萨克斯也是黄铜做的。铜锌比例不同，颜色也不同。',
      example: { q: '做一个 10 g 的黄铜弹壳，需要铜和锌各多少克？',
        steps: ['m(Cu) = 10 g × 70% = 7 g', 'm(Zn) = 10 g × 30% = 3 g'], a: '铜 7 g，锌 3 g' },
      exercise() {
        const m = pick([5, 6, 8, 12, 15, 20, 25]);
        if (Math.random() < 0.5) return { q: `做 ${m} g 黄铜弹壳（含铜 70%），需要铜多少 g？`, answer: m * 0.7, unit: 'g', steps: [`m(Cu) = ${m} × 70% = ${fmt(m * 0.7)} g`] };
        return { q: `做 ${m} g 黄铜弹壳（含锌 30%），需要锌多少 g？`, answer: m * 0.3, unit: 'g', steps: [`m(Zn) = ${m} × 30% = ${fmt(m * 0.3)} g`] };
      } }),
    R('ammo_incendiary', {
      group: '弹药', out: { ammo_incendiary: 20 }, inputs: { lead: 1, magnesium: 1 },
      principle: '弹头前端装着镁粉。镁很活泼，被撞击加热后剧烈燃烧，放出大量的热和耀眼的白光，能把目标点着。',
      equation: '2Mg + O₂ —点燃→ 2MgO',
      life: '老式照相闪光灯、烟花里的白光、户外打火棒都用镁。镁着火不能用水或二氧化碳扑灭（会继续反应），要用沙土盖灭。',
      example: { q: '2.4 g 镁完全燃烧，生成多少 g 氧化镁？',
        steps: ['M(Mg) = 24 g/mol，n(Mg) = 2.4 ÷ 24 = 0.1 mol', 'n(MgO) = n(Mg) = 0.1 mol', 'm(MgO) = 0.1 × 40 = 4.0 g'], a: '4.0 g' },
      exercise() {
        const m = pick([1.2, 3.6, 4.8, 6, 7.2, 12]);
        return { q: `${m} g 镁完全燃烧，生成多少 g 氧化镁？（Mg=24，O=16）`, answer: m * 40 / 24, unit: 'g',
          steps: [`n(Mg) = ${m} ÷ 24 = ${fmt(m / 24)} mol`, `m(MgO) = ${fmt(m / 24)} × 40 = ${fmt(m * 40 / 24)} g`] };
      } }),
    R('ammo_freeze', {
      group: '弹药', out: { ammo_freeze: 20 }, inputs: { copper: 1, ln2: 1 },
      principle: '弹头里封着少量液氮（−196 °C）。命中时外壳破裂，液氮瞬间气化、吸收大量的热，把目标冻僵。1 体积液氮能变成约 700 体积的氮气。',
      equation: 'N₂(l) → N₂(g)（吸热）；标准状况下 1 mol 气体约占 22.4 L',
      life: '液氮冰淇淋、医院冷冻治疗都利用液氮急速降温。液氮大量挥发会挤走氧气，在密闭小房间里使用很危险。',
      example: { q: '56 g 液氮全部气化，在标准状况下体积是多少升？',
        steps: ['M(N₂) = 28 g/mol，n = 56 ÷ 28 = 2 mol', 'V = 2 mol × 22.4 L/mol = 44.8 L'], a: '44.8 L' },
      exercise() {
        const m = pick([14, 28, 42, 70, 84, 140]);
        return { q: `${m} g 液氮全部气化，标准状况下体积约多少升？（N=14）`, answer: m / 28 * 22.4, unit: 'L',
          steps: [`n = ${m} ÷ 28 = ${fmt(m / 28)} mol`, `V = ${fmt(m / 28)} × 22.4 = ${fmt(m / 28 * 22.4)} L`] };
      } }),
    R('smoke', {
      group: '投掷物', out: { smoke: 1 }, inputs: { ammonia: 1, hcl: 1 },
      principle: '氨气（NH₃）和氯化氢（HCl）一碰面，立刻化合成氯化铵（NH₄Cl）的白色固体小颗粒，悬浮在空气里就是“白烟”。注意：烟是固体小颗粒，雾是小液滴。',
      equation: 'NH₃ + HCl → NH₄Cl',
      life: '化学课的经典实验：蘸了浓氨水和浓盐酸的两根玻璃棒靠近，中间会冒白烟。氯化铵也是一种常用的氮肥。',
      safety: '氨水和盐酸都有刺激性、腐蚀性，只能在通风的地方由老师演示。',
      example: { q: '3.4 g NH₃ 和足量 HCl 反应，生成多少 g NH₄Cl？',
        steps: ['M(NH₃) = 17 g/mol，n = 3.4 ÷ 17 = 0.2 mol', 'n(NH₄Cl) = 0.2 mol', 'm = 0.2 × 53.5 = 10.7 g'], a: '10.7 g' },
      exercise() {
        const m = pick([1.7, 5.1, 6.8, 8.5, 17, 34]);
        return { q: `${m} g NH₃ 和足量 HCl 反应，生成多少 g NH₄Cl？（N=14，H=1，Cl=35.5）`, answer: m / 17 * 53.5, unit: 'g',
          steps: [`n(NH₃) = ${m} ÷ 17 = ${fmt(m / 17)} mol`, `m(NH₄Cl) = ${fmt(m / 17)} × 53.5 = ${fmt(m / 17 * 53.5)} g`] };
      } }),
    R('molotov', {
      group: '投掷物', out: { molotov: 1 }, inputs: { ethanol: 2 },
      principle: '乙醇容易挥发、容易燃烧。瓶子摔碎后酒精铺开，和空气中的氧气剧烈燃烧。燃烧要同时满足三个条件：可燃物、氧气、温度达到着火点——这就是“燃烧三角”。',
      equation: 'C₂H₅OH + 3O₂ —点燃→ 2CO₂ + 3H₂O',
      life: '酒精灯、火锅固体燃料都是醇类在燃烧。灭火就是破坏燃烧三角中的任意一边：用湿布盖住隔绝氧气、移走可燃物、或者降温。',
      safety: '现实中酒精着火要用湿抹布盖灭，不要用嘴吹，也不要泼水让它流开。',
      example: { q: '46 g 乙醇完全燃烧，需要多少 mol O₂？',
        steps: ['M(C₂H₅OH) = 46 g/mol，n = 46 ÷ 46 = 1 mol', '1 mol 乙醇需要 3 mol O₂'], a: '3 mol' },
      exercise() {
        const m = pick([23, 69, 92, 115, 138]);
        return { q: `${m} g 乙醇完全燃烧，需要多少 mol O₂？（C=12，H=1，O=16）`, answer: m / 46 * 3, unit: 'mol',
          steps: [`n(乙醇) = ${m} ÷ 46 = ${fmt(m / 46)} mol`, `n(O₂) = 3 × ${fmt(m / 46)} = ${fmt(m / 46 * 3)} mol`] };
      } }),
    R('chlorine', {
      group: '投掷物', out: { chlorine: 1 }, inputs: { bleach: 1, vinegar: 1 },
      principle: '84 消毒液的有效成分是次氯酸钠（NaClO），里面同时含有氯化钠。遇到醋酸这样的酸，+1 价的氯和 −1 价的氯“归中”成 0 价的氯气——一种黄绿色、有强烈刺激性气味的有毒气体。',
      equation: 'NaClO + NaCl + 2CH₃COOH → Cl₂↑ + 2CH₃COONa + H₂O',
      life: '自来水厂用氯气消毒，游泳池的“消毒水味”也来自含氯消毒剂。',
      safety: '⚠ 现实警告：家里绝对不要把 84 消毒液、漂白水和洁厕灵、白醋等酸性清洁剂混在一起用！每年都有人因此吸入氯气中毒。氯气比空气重，会沉在低处。万一闻到刺鼻气味，立刻离开，往高处、上风处走，并开窗通风。',
      example: { q: 'NaClO 中氯元素的化合价是多少？',
        steps: ['Na 为 +1 价，O 为 −2 价，设 Cl 为 x', '(+1) + x + (−2) = 0', 'x = +1'], a: '+1' },
      exercise() {
        return pick([
          { q: '反应生成的 Cl₂ 中，氯元素的化合价是？', choices: ['−1', '0', '+1', '+5'], answer: 1, steps: ['单质中元素的化合价为 0'] },
          { q: 'NaCl 中氯元素的化合价是？', choices: ['−1', '0', '+1', '+7'], answer: 0, steps: ['Na 为 +1 价，化合物中正负化合价代数和为 0，所以 Cl 为 −1'] },
          { q: '氯气的摩尔质量是 71 g/mol，空气的平均摩尔质量约 29 g/mol。氯气泄漏后会？', choices: ['往高处飘散', '沉在低处', '均匀分布在房间里'], answer: 1, steps: ['71 > 29，氯气比空气重，会沉在低处'] },
          { q: '在家闻到氯气的刺鼻气味，正确做法是？', choices: ['躲到地下室', '往高处、上风处撤离并开窗通风', '再倒点消毒液中和'], answer: 1, steps: ['氯气比空气重，要往高处和上风处走，并通风'] },
        ]);
      } }),
    R('flashbang', {
      group: '投掷物', out: { flashbang: 1 }, inputs: { magnesium: 1 },
      principle: '闪光震撼弹里装的就是燃烧弹用的镁粉。镁和空气里的氧气剧烈反应，放出大量的热和白光。关键在“密闭的小铁罐”：反应在一瞬间完成，罐里的空气来不及跑出去，被急剧加热。体积几乎不变时，气体的压强和温度（开尔文）成正比——温度升高好几倍，压强也升高好几倍，高压气体从罐上的小孔冲出去，就是那一声巨响。它不产生破片，主要靠声音让人耳鸣、发懵。',
      equation: '2Mg + O₂ → 2MgO（放热）；体积不变时 p₁ / T₁ = p₂ / T₂',
      life: '老式照相机的闪光粉、焰火里的白光都用过镁粉。镁条燃烧的光很刺眼，化学课上做镁条燃烧实验时不要直视。',
      safety: '燃烧的镁不能用水灭（会和水反应放出氢气），要用沙子盖灭。',
      example: { q: '密封罐里的空气从 27 °C 被加热到 627 °C，体积不变，压强变成原来的几倍？',
        steps: ['先换成开尔文：T₁ = 27 + 273 = 300 K，T₂ = 627 + 273 = 900 K', '体积不变：p₂ / p₁ = T₂ / T₁', '= 900 / 300 = 3 倍'], a: '3 倍' },
      exercise() {
        if (Math.random() < .5) {
          const t2 = pick([327, 477, 627, 927, 1227]);
          return { q: `密封罐里的空气从 27 °C 被加热到 ${t2} °C，体积不变，压强变成原来的几倍？`, answer: (t2 + 273) / 300, unit: '倍',
            steps: ['T₁ = 27 + 273 = 300 K', `T₂ = ${t2} + 273 = ${t2 + 273} K`, `p₂ / p₁ = ${t2 + 273} / 300 = ${fmt((t2 + 273) / 300)}`] };
        }
        const m = pick([1.2, 2.4, 3.6, 4.8, 7.2]);
        return { q: `2Mg + O₂ → 2MgO。${m} g 镁完全燃烧，需要多少克氧气？（Mg = 24，O = 16）`, answer: m / 24 / 2 * 32, unit: 'g',
          steps: [`n(Mg) = ${m} ÷ 24 = ${fmt(m / 24)} mol`, `n(O₂) = n(Mg) ÷ 2 = ${fmt(m / 48)} mol`, `m(O₂) = ${fmt(m / 48)} × 32 = ${fmt(m / 48 * 32)} g`] };
      } }),
    R('freezeNade', {
      group: '投掷物', out: { freezeNade: 1 }, inputs: { ln2: 2 },
      principle: '液氮的沸点是 −196 °C。罐子破裂后，大量液氮瞬间气化、吸收热量，周围温度骤降：人会因为冷休克僵住一下，皮肤冻伤，肌肉变冷后动作明显变慢。人体有体温，现实中不会被瞬间冻成冰块（游戏里把长时间冻伤画成了身上慢慢结满白霜）。',
      equation: 'T(K) = t(°C) + 273',
      life: '液氮倒在桌上会像小珠子一样到处乱滚——底部瞬间气化，形成一层气垫（莱顿弗罗斯特效应）。',
      example: { q: '液氮的沸点 −196 °C 等于多少 K？',
        steps: ['T = t + 273', 'T = −196 + 273 = 77 K'], a: '77 K' },
      exercise() {
        const [label, t] = pick([['液氧的沸点', -183], ['干冰的升华温度', -78], ['液氢的沸点', -253], ['液氦的沸点', -269], ['冰的熔点', 0], ['水的沸点', 100], ['酒精的沸点', 78]]);
        return { q: `${label}是 ${t} °C，等于多少 K？`, answer: t + 273, unit: 'K', tolerance: 0.6,
          steps: [`T = ${t} + 273 = ${t + 273} K`] };
      } }),
    R('thermite', {
      group: '开锁', out: { thermite: 1 }, inputs: { aluminum: 1, rust: 1 },
      principle: '铝比铁活泼。在高温下，铝能把铁从氧化铁里“抢”出来，同时放出大量的热，生成的铁直接是熔化的铁水，能把锁熔穿。铝热剂自己带着氧（在 Fe₂O₃ 里），所以连水下也能反应。',
      equation: '2Al + Fe₂O₃ —高温→ 2Fe + Al₂O₃',
      life: '铁路工人用铝热反应焊接钢轨；冶金工业用它冶炼难熔的金属。',
      example: { q: '这个反应里，谁是还原剂？铁的化合价怎么变？',
        steps: ['Al：0 价 → +3 价，失去电子，是还原剂', 'Fe：+3 价 → 0 价，得到电子，被还原', 'Fe₂O₃ 是氧化剂'], a: 'Al 是还原剂；Fe 从 +3 降到 0' },
      exercise() {
        return pick([
          { q: '每生成 1 mol Fe，转移多少 mol 电子？', answer: 3, unit: 'mol', steps: ['Fe：+3 → 0，每个 Fe 得到 3 个电子'] },
          { q: '2 mol Al 完全反应，一共转移多少 mol 电子？', answer: 6, unit: 'mol', steps: ['Al：0 → +3，每个 Al 失去 3 个电子', '2 × 3 = 6 mol'] },
          { q: '反应中的氧化剂是？', choices: ['Al', 'Fe₂O₃', 'Fe', 'Al₂O₃'], answer: 1, steps: ['Fe₂O₃ 中的 Fe 得到电子，化合价降低，所以 Fe₂O₃ 是氧化剂'] },
          { q: 'Al₂O₃ 中铝元素的化合价是？', choices: ['0', '+2', '+3', '−3'], answer: 2, steps: ['O 为 −2 价：2x + 3 × (−2) = 0，x = +3'] },
        ]);
      } }),
    R('armorkit', {
      group: '防护', out: { armorkit: 1 }, inputs: { ceramic: 1, aramid: 1 },
      principle: '现代防弹插板是“陶瓷 + 凯夫拉”的复合结构：迎弹面是硬度很高的氧化铝陶瓷（Al₂O₃），把子弹撞碎、磨钝，把冲击分散开；背面是凯夫拉。凯夫拉是一种芳纶：由许多苯环和酰胺键（–CO–NH–）连成的长链高分子。分子链笔直、排列整齐，链与链之间有大量氢键，所以同样重量下强度约是钢的 5 倍。子弹打上来时，纤维网把冲击分散开。',
      equation: '重复单元：–[CO–C₆H₄–CO–NH–C₆H₄–NH]–',
      life: '防弹衣、防弹头盔、消防服、赛车服、光缆的加强芯都用芳纶。',
      example: { q: '凯夫拉的链与链之间主要靠什么作用力“拉”在一起？',
        steps: ['一条链上酰胺键的 N–H', '和另一条链上的 C=O 之间形成氢键', '大量氢键让纤维非常结实'], a: '氢键' },
      exercise() {
        return pick([
          { q: '凯夫拉分子中连接单体的化学键是？', choices: ['酯键', '酰胺键', '醚键', '离子键'], answer: 1, steps: ['芳纶属于聚酰胺，单体之间以酰胺键 –CO–NH– 相连'] },
          { q: '凯夫拉链与链之间最主要的作用力是？', choices: ['氢键', '离子键', '金属键'], answer: 0, steps: ['N–H 与 C=O 之间形成氢键'] },
          { q: '一件防弹衣用了 2 kg 芳纶。如果要同样强度的钢，质量约是芳纶的 5 倍，需要多少 kg 钢？', answer: 10, unit: 'kg', steps: ['2 kg × 5 = 10 kg'] },
          { q: '氧化铝 Al₂O₃ 的摩尔质量是多少 g/mol？（Al = 27，O = 16）', answer: 102, unit: 'g/mol', steps: ['2 × 27 + 3 × 16', '= 54 + 48 = 102 g/mol'] },
          { q: '陶瓷 + 凯夫拉的插板里，哪一层负责把子弹撞碎、磨钝？', choices: ['外层的陶瓷', '里层的凯夫拉', '中间的胶'], answer: 0, steps: ['陶瓷非常硬，迎弹面用陶瓷把弹头撞碎', '凯夫拉在背面兜住碎片'] },
        ]);
      } }),
    R('glasskit', {
      group: '防护', out: { glasskit: 1 }, inputs: { polycarb: 1 },
      principle: '聚碳酸酯（PC）是一种有机高分子：许多重复单元 C₁₆H₁₄O₃ 首尾相连成长链，链上有苯环，又硬又韧，而且透明。普通玻璃（硅酸盐）是脆的，被子弹打中会碎成尖片；PC 被打中时长链会被拉长、整块凹下去，把子弹的能量吸收掉。防弹玻璃就是“玻璃 + PC”一层层压起来：外层玻璃把弹头撞扁，里层 PC 把冲击和碎片兜住。修观察窗就是换上一块新的 PC 窗片，再压紧橡胶密封条。',
      equation: '重复单元 C₁₆H₁₄O₃：M = 16 × 12 + 14 × 1 + 3 × 16 = 254 g/mol',
      life: '温室顶棚、护目镜、摩托车头盔面罩、光盘、防弹玻璃都用聚碳酸酯。',
      safety: '聚碳酸酯怕丙酮之类的有机溶剂（会发白、开裂），清洁用清水或中性肥皂水。切割窗片要戴手套和护目镜。',
      example: { q: '某块聚碳酸酯的平均相对分子质量是 25400，它的平均聚合度 n 约是多少？（重复单元 C₁₆H₁₄O₃ 的式量为 254）',
        steps: ['聚合度 = 高分子的相对分子质量 ÷ 重复单元的式量', 'n = 25400 ÷ 254 = 100'], a: '100' },
      exercise() {
        if (Math.random() < .5) {
          const n = pick([50, 80, 100, 120, 150, 200]);
          return { q: `某块聚碳酸酯的平均相对分子质量是 ${n * 254}，它的平均聚合度 n 是多少？（重复单元 C₁₆H₁₄O₃ 的式量为 254）`, answer: n, unit: '',
            steps: ['聚合度 = 相对分子质量 ÷ 重复单元式量', `n = ${n * 254} ÷ 254 = ${n}`] };
        }
        return pick([
          { q: '聚碳酸酯重复单元 C₁₆H₁₄O₃ 的式量是多少？（C = 12，H = 1，O = 16）', answer: 254, unit: '', steps: ['16 × 12 + 14 × 1 + 3 × 16', '= 192 + 14 + 48 = 254'] },
          { q: '聚碳酸酯属于哪一类材料？', choices: ['有机高分子材料', '无机非金属材料', '金属材料'], answer: 0, steps: ['它是由许多重复单元连成长链的高分子，含碳，属于有机高分子材料'] },
          { q: '子弹打在聚碳酸酯窗片上，窗片通常会怎样？', choices: ['像普通玻璃一样碎成尖片', '凹陷、发白，把能量吸收掉', '熔化成液体'], answer: 1, steps: ['PC 又韧又有弹性，长链被拉长、整块凹下去来吸收能量', '普通玻璃是脆的，才会碎成尖片'] },
          { q: '清洁聚碳酸酯观察窗最好用什么？', choices: ['丙酮', '清水或中性肥皂水', '浓硫酸'], answer: 1, steps: ['丙酮等有机溶剂会让 PC 发白、开裂', '浓硫酸有强腐蚀性', '用清水或中性肥皂水最安全'] },
        ]);
      } }),
    R('strobe', {
      group: '防护', out: { strobe: 1 }, inputs: { battery: 1, copper: 1, aluminum: 1 },
      principle: '干电池是把化学能变成电能的装置：负极的锌失去电子（Zn − 2e⁻ → Zn²⁺），电子沿着铜线流过 LED，再回到正极被二氧化锰得到——电子定向移动就是电流，LED 就亮了。铝箔像一面镜子，把光反射成一束。频闪电路让灯每秒闪十几次，人眼的瞳孔来不及调节，就会被晃得看不清。',
      equation: '负极：Zn − 2e⁻ → Zn²⁺；1 mol Zn 失去 2 mol 电子',
      life: '手电筒、自行车尾灯、警车的爆闪灯都是这个原理。',
      safety: '强光不要对着人的眼睛照，频闪光可能让光敏性癫痫的人发病。废电池要投进“有害垃圾”桶。',
      example: { q: '电池负极消耗了 1.3 g 锌，转移了多少 mol 电子？（Zn = 65）',
        steps: ['n(Zn) = 1.3 ÷ 65 = 0.02 mol', '每个 Zn 失去 2 个电子：n(e⁻) = 0.02 × 2 = 0.04 mol'], a: '0.04 mol' },
      exercise() {
        if (Math.random() < .5) {
          const m = pick([0.65, 1.3, 1.95, 3.25, 6.5]);
          return { q: `电池负极消耗了 ${m} g 锌，转移了多少 mol 电子？（Zn = 65）`, answer: m / 65 * 2, unit: 'mol',
            steps: [`n(Zn) = ${m} ÷ 65 = ${fmt(m / 65)} mol`, `n(e⁻) = ${fmt(m / 65)} × 2 = ${fmt(m / 65 * 2)} mol`] };
        }
        const n = pick([0.02, 0.04, 0.1, 0.2, 0.3]);
        return { q: `频闪灯工作时电路里转移了 ${n} mol 电子，负极消耗了多少克锌？（Zn = 65）`, answer: n / 2 * 65, unit: 'g',
          steps: [`n(Zn) = n(e⁻) ÷ 2 = ${fmt(n / 2)} mol`, `m(Zn) = ${fmt(n / 2)} × 65 = ${fmt(n / 2 * 65)} g`] };
      } }),
    R('gasmask', {
      group: '防护', out: { gasmask: 1 }, inputs: { carbon: 2 },
      principle: '把木炭在高温下“活化”，里面就布满纳米级的小孔，1 g 活性炭的表面积能达到约 1000 m²（两三个篮球场那么大）。有毒气体分子会被吸附在这些孔的表面上——这是物理吸附。',
      equation: '吸附：气体分子 + 活性炭表面 → 被固定在小孔里',
      life: '冰箱除味剂、净水器滤芯、新装修房子里放的炭包、防毒面具滤罐都用活性炭。',
      example: { q: '一个滤罐装了 30 g 活性炭（约 1000 m²/g），总表面积约多少？',
        steps: ['S = 30 g × 1000 m²/g', 'S = 30000 m²'], a: '30000 m²' },
      exercise() {
        const m = pick([20, 40, 50, 60, 80]);
        return { q: `滤罐里装了 ${m} g 活性炭（约 1000 m²/g），总表面积约多少 m²？`, answer: m * 1000, unit: 'm²',
          steps: [`S = ${m} × 1000 = ${m * 1000} m²`] };
      } }),
    R('battery', {
      group: '拆解', out: { zinc: 1, mno2: 1, carbon: 1 }, inputs: { battery: 1 }, noQuiz: true,
      principle: '锌锰干电池里：外壳的锌筒是负极（Zn − 2e⁻ → Zn²⁺），中间的石墨棒是正极，周围填着二氧化锰和氯化铵糊。拆开就能分别回收锌、二氧化锰和碳（石墨棒）。',
      equation: '负极：Zn − 2e⁻ → Zn²⁺',
      life: '现实中废电池要投进“有害垃圾”桶，不要自己拆，尤其是锂电池，拆开可能起火。',
    }),
    // 加密配方：只需要“爆炸配方”卡，不展示任何原理或制作方法
    R('frag', { group: '军用', out: { frag: 1 }, inputs: { blueprint: 1 }, noQuiz: true, secret: true }),
    R('c4', { group: '军用', out: { c4: 1 }, inputs: { blueprint: 1 }, noQuiz: true, secret: true }),
  ];
  const RECIPE = Object.fromEntries(RECIPES.map(r => [r.id, r]));
  const RECIPE_GROUPS = ['医疗', '补给', '弹药', '投掷物', '开锁', '防护', '拆解', '军用'];

  // 哪些配方用到了这种材料（用于物品卡“用途”）
  function usesOf(id) {
    return RECIPES.filter(r => (r.inputs && r.inputs[id]) || (r.catalyst && r.catalyst[id]))
      .map(r => ITEMS[Object.keys(r.out)[0]] ? (r.id === 'battery' ? '拆解' : ITEMS[Object.keys(r.out)[0]].name) : r.id);
  }

  /* ---------- 掉落表 ---------- */
  // [物品, 最少, 最多, 概率]
  const LOOT = {
    kitchen: { rolls: [2, 4], items: [['salt', 1, 2, .7], ['sugar', 1, 2, .6], ['vinegar', 1, 1, .6], ['aluminum', 1, 1, .5], ['caffeine', 1, 1, .45], ['water', 1, 2, .5]] },
    fridge: { rolls: [1, 3], items: [['water', 1, 2, .8], ['energy', 1, 1, .35], ['sugar', 1, 1, .3], ['electrolyte', 1, 1, .15]] },
    bathroom: { rolls: [1, 3], items: [['bleach', 1, 1, .75], ['hcl', 1, 1, .6], ['h2o2', 1, 1, .45], ['electrolyte', 1, 1, .2]] },
    bedroom: { rolls: [1, 3], items: [['battery', 1, 2, .6], ['silver', 1, 1, .2], ['ethanol', 1, 1, .3], ['electrolyte', 1, 1, .25], ['energy', 1, 1, .2]] },
    shed: { rolls: [2, 3], items: [['lead', 1, 2, .6], ['copper', 1, 1, .5], ['ethanol', 1, 1, .45], ['battery', 1, 1, .4], ['rust', 1, 1, .4], ['carbon', 1, 2, .45], ['polycarb', 1, 1, .25]] },
    greenhouse: { rolls: [2, 3], items: [['ammonia', 1, 1, .75], ['bleach', 1, 1, .35], ['rust', 1, 1, .5], ['aluminum', 1, 1, .3], ['water', 1, 2, .45], ['polycarb', 1, 1, .55]] },
    supply: { rolls: [2, 4], items: [['electrolyte', 1, 1, .5], ['medkit', 1, 1, .35], ['energy', 1, 1, .45], ['ammo_normal', 20, 30, .6], ['ammo_incendiary', 10, 15, .25], ['ammo_freeze', 10, 15, .2], ['frag', 1, 1, .3], ['smoke', 1, 1, .3], ['molotov', 1, 1, .2], ['armorkit', 1, 1, .15], ['salt', 1, 2, .3], ['water', 1, 2, .3], ['ethanol', 1, 1, .25]] },
    crate: { rolls: [1, 3], items: [['battery', 1, 1, .4], ['copper', 1, 1, .35], ['zinc', 1, 1, .35], ['lead', 1, 1, .35], ['rust', 1, 1, .3], ['sugar', 1, 1, .2], ['ammo_normal', 15, 30, .3], ['energy', 1, 1, .12]] },
    ammo: { rolls: [1, 3], items: [['ammo_normal', 20, 40, .9], ['ammo_incendiary', 10, 20, .25], ['frag', 1, 1, .3], ['smoke', 1, 1, .2], ['blueprint', 1, 1, .12], ['flashbang', 1, 1, .3]] },
    footlocker: { rolls: [1, 3], items: [['caffeine', 1, 1, .5], ['sugar', 1, 1, .4], ['aramid', 1, 1, .35], ['electrolyte', 1, 1, .3], ['energy', 1, 1, .3], ['battery', 1, 1, .3], ['polycarb', 1, 1, .2]] },
    reagent: { rolls: [2, 4], items: [['ethanol', 1, 1, .6], ['h2o2', 1, 1, .5], ['mno2', 1, 1, .45], ['hcl', 1, 1, .5], ['salt', 1, 1, .4], ['water', 1, 2, .7], ['magnesium', 1, 1, .25], ['ammonia', 1, 1, .25], ['ln2', 1, 1, .1]] },
    medfridge: { rolls: [1, 3], items: [['epinephrine', 1, 1, .55], ['electrolyte', 1, 2, .6], ['water', 1, 1, .4], ['medkit', 1, 1, .25]] },
    metals: { rolls: [2, 3], items: [['magnesium', 1, 1, .6], ['aluminum', 1, 1, .5], ['copper', 1, 1, .4], ['zinc', 1, 1, .4], ['ceramic', 1, 2, .4]] },
    dewar: { rolls: [1, 1], items: [['ln2', 1, 2, 1]] },
    parts: { rolls: [2, 3], items: [['copper', 1, 2, .7], ['zinc', 1, 1, .5], ['battery', 1, 2, .5], ['magnesium', 1, 1, .4], ['lead', 1, 1, .3], ['ceramic', 1, 2, .4]] },
    pipes: { rolls: [1, 3], items: [['lead', 1, 1, .5], ['rust', 1, 2, .7], ['copper', 1, 1, .3]] },
    dive: { rolls: [1, 2], items: [['lead', 1, 2, .6], ['battery', 1, 1, .4], ['energy', 1, 1, .25]] },
    tower: { rolls: [2, 3], items: [['ammo_normal', 15, 30, .6], ['energy', 1, 1, .4], ['lead', 1, 1, .4], ['battery', 1, 1, .3], ['frag', 1, 1, .15]] },
    wreck: { rolls: [2, 3], items: [['bronze', 1, 2, .75], ['silver', 1, 1, .4], ['lead', 1, 1, .3], ['copper', 1, 1, .3]] },
    wreckLocked: { rolls: [2, 4], items: [['gold', 1, 2, .85], ['silver', 1, 1, .5], ['epinephrine', 1, 1, .4], ['armorkit', 1, 1, .3]] },
    safe: { rolls: [2, 3], items: [['silver', 1, 1, .5], ['gold', 1, 1, .25], ['adrenaline', 1, 1, .35], ['epinephrine', 1, 1, .3], ['c4', 1, 1, .25], ['medkit', 1, 1, .4], ['blueprint', 1, 1, .15]] },
    campLocked: { rolls: [2, 4], items: [['blueprint', 1, 2, .6], ['c4', 1, 1, .5], ['armorkit', 1, 1, .5], ['frag', 1, 2, .6], ['aramid', 1, 2, .5], ['ammo_incendiary', 20, 20, .35], ['ceramic', 1, 2, .4], ['flashbang', 1, 1, .3], ['glasskit', 1, 1, .35]] },
    labLocked: { rolls: [3, 4], items: [['epinephrine', 1, 2, .7], ['ln2', 1, 1, .6], ['armorkit', 1, 1, .4], ['adrenaline', 1, 1, .4], ['gold', 1, 1, .2], ['magnesium', 1, 1, .4], ['blueprint', 1, 1, .15], ['ceramic', 1, 2, .4]] },
    pumpLocked: { rolls: [2, 4], items: [['magnesium', 1, 2, .6], ['copper', 1, 2, .6], ['armorkit', 1, 1, .4], ['c4', 1, 1, .4], ['ammo_freeze', 20, 20, .35], ['blueprint', 1, 1, .2], ['ceramic', 1, 2, .4]] },
    // 敌人子弹无限，但盒子里只掉 40–60 发
    soldier: { rolls: [2, 4], items: [['ammo_normal', 40, 60, 1], ['electrolyte', 1, 1, .15], ['energy', 1, 1, .15], ['caffeine', 1, 1, .15], ['aramid', 1, 1, .12], ['frag', 1, 1, .12], ['armorkit', 1, 1, .08], ['smoke', 1, 1, .08], ['c4', 1, 1, .05], ['blueprint', 1, 1, .05], ['ln2', 1, 1, .2]] },
    disruptor: { rolls: [2, 4], items: [['ammo_normal', 40, 60, 1], ['ammoniaNade', 1, 2, .85], ['ammonia', 1, 1, .3], ['salt', 1, 1, .3], ['electrolyte', 1, 1, .2]] },
    leader: { rolls: [3, 5], items: [['ammo_normal', 40, 60, 1], ['blueprint', 1, 1, .4], ['ammo_incendiary', 10, 20, .3], ['armorkit', 1, 1, .25], ['frag', 1, 1, .3], ['adrenaline', 1, 1, .15], ['ln2', 1, 2, .45]] },
  };

  function rollLoot(table) {
    const spec = LOOT[table];
    const out = {};
    if (!spec) return out;
    const rolls = spec.rolls[0] + Math.floor(Math.random() * (spec.rolls[1] - spec.rolls[0] + 1));
    const pool = spec.items.slice();
    let got = 0;
    for (let pass = 0; pass < 3 && got < rolls; pass++) {
      for (const [id, lo, hi, p] of pool) {
        if (got >= rolls) break;
        if (out[id] || Math.random() > p) continue;
        out[id] = lo + Math.floor(Math.random() * (hi - lo + 1));
        got++;
      }
    }
    if (!got && pool.length) { const [id, lo] = pool[0]; out[id] = lo; }
    return out;
  }

  function valueOf(bag) {
    let v = 0;
    for (const [id, n] of Object.entries(bag || {})) {
      const it = ITEMS[id];
      if (it && !it.perUnit) v += (it.value || 0) * n;
    }
    return v;
  }

  // 容量：玩家的背包（物品：材料、贵重物品、备用插板、工具）和胸挂（弹药、投掷物、药品和兴奋剂）都不限格子，
  // 搜到什么都能拿。队友仍然是背包 30 格、胸挂 20 格。弹药每 30 发算 1 格；防毒面具和门禁卡不占格。
  const CAP = { bag: Infinity, rig: Infinity, allyBag: 30, allyRig: 20, ammoStack: 30 };
  const inRig = id => ['ammo', 'throwable', 'med'].includes(ITEMS[id]?.cat);
  const bagged = id => { const c = ITEMS[id]?.cat; return c === 'material' || c === 'valuable' || c === 'armor' || (c === 'tool' && id !== 'gasmask'); };

  // 敌人盒子里的合成材料：普通士兵 10 件，巡逻队长 20 件（稀有材料概率翻倍）
  // 题目难度：标准 = 自己算出数字填进去；简单 = 三选一。只能调难度，没有任何跳过做题的办法
  const quizLevel = () => { try { return localStorage.getItem('creek.quiz') === 'easy' ? 'easy' : 'normal'; } catch { return 'normal'; } };
  function makeExercise(r) {
    const e = r.exercise();
    if (quizLevel() !== 'easy' || e.choices) return e;
    const a = e.answer, show = v => fmt(v) + (e.unit ? ' ' + e.unit : '');
    const opts = [a];
    // 错误选项来自常见错误：单位没换算（×10、×0.1、×1000）、比例弄反（×2、×0.5）
    for (const k of [10, .1, 2, .5, 1000, .001]) { if (opts.length >= 3) break; const v = +(a * k).toPrecision(4); if (v > 0 && !opts.some(o => Math.abs(o - v) < 1e-9)) opts.push(v); }
    for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
    return { ...e, choices: opts.map(show), answer: opts.indexOf(a), easy: true };
  }
  const MATERIAL_POOL = [['water', 10], ['salt', 8], ['copper', 7], ['lead', 7], ['sugar', 6], ['zinc', 6], ['ethanol', 6], ['aluminum', 6], ['rust', 6], ['battery', 6],
    ['caffeine', 5], ['bleach', 5], ['vinegar', 5], ['ammonia', 5], ['hcl', 5], ['carbon', 5], ['h2o2', 4], ['mno2', 4], ['magnesium', 3], ['aramid', 3], ['ceramic', 3], ['ln2', 2], ['epinephrine', 1.5], ['blueprint', 1]];
  const RARE = new Set(['magnesium', 'aramid', 'ceramic', 'ln2', 'epinephrine', 'blueprint']);
  function rollMaterials(n, rareBoost = 1) {
    const pool = MATERIAL_POOL.map(([id, w]) => [id, RARE.has(id) ? w * rareBoost : w]);
    const total = pool.reduce((s, [, w]) => s + w, 0), out = {};
    for (let i = 0; i < n; i++) {
      let r = Math.random() * total;
      for (const [id, w] of pool) { r -= w; if (r <= 0) { out[id] = (out[id] || 0) + 1; break; } }
    }
    return out;
  }
  function enemyLoot(kind) {
    const out = rollLoot(kind === 'leader' ? 'leader' : kind === 'disruptor' ? 'disruptor' : 'soldier');
    for (const [id, n] of Object.entries(rollMaterials(kind === 'leader' ? 20 : 10, kind === 'leader' ? 2 : 1))) out[id] = (out[id] || 0) + n;
    return out;
  }

  window.GameData = {
    ITEMS, CATS, AMMO, AMMO_ORDER, THROWS, THROW_ORDER, MEDS, MED_ORDER, EFFECT,
    SHIELD: { window: 25, strobeCd: 6 },
    RECIPES, RECIPE, RECIPE_GROUPS, makeExercise, quizLevel, LOOT, rollLoot, rollMaterials, enemyLoot, valueOf, usesOf, bagged, inRig, CAP, fmt, DUR, ARMOR_MAX,
  };
})();
