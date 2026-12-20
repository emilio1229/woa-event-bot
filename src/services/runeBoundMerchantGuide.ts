import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";

const PREFIX = "woa:realm:runebound:guide";
type Section = { id: string; category: string; title: string; version: string; body: string };
const make = (lines: string[]) => lines.join("\n");

const sections: Section[] = [
{ id:"minimum", category:"Merchant Rules", title:"Minimum Pricing Guidelines", version:"V1.0", body:make([
"To maintain a fair, balanced and sustainable community economy, all registered Runebound Merchants must adhere to the approved minimum sale prices.",
"**General Requirements**",
"• All listed prices are minimum sale prices.",
"• Merchants may sell above the minimum price.",
"• Discounts must not reduce prices below the approved minimum.",
"• Bundle deals must comply with minimum pricing requirements.",
"• All completed transactions must be recorded in the Runebound Transaction History channel.",
"• Unlisted items require Council pricing approval.",
"• All sales must comply with the Trading & Economy Protection Rules.",
"• Blueprint sales are prohibited. Only finished crafted equipment may be sold.",
"Prices are subject to review and adjustment by the Council to maintain a healthy community economy.",
"All prices are listed in in-game points.",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"creatures", category:"Creature Trading", title:"Creature Pricing", version:"V1.1", body:make([
"“The following minimum sale prices apply to approved creature sales across the cluster.”",
"**Tier minimums**",
"• C-Class — 2,000","• B-Class — 4,000","• A-Class — 10,000","• S-Tier — 15,000","• Legendary Tier — 20,000","• Tek Variant — +4,000",
"**High Base Stat Surcharges**",
"• 0–49 — No Charge","• 50–54 — +1,250","• 55–59 — +2,500","• 60–64 — +5,000","• 65–69 — +7,500","• 70–74 — +10,000","• 75–79 — +12,500","• 80+ — +15,000",
"“No longer a maximum base stat restriction on legitimately obtained creatures. However, following surcharges must be applied to each qualifying base stat individually.”",
"**Minimum Price Calculation**",
"Creature Tier Price + Base Stat Surcharges + Mutation Surcharge + Applicable Variant/Rarity Surcharges = Minimum Selling Price.",
"**Example – A-Class Rex**",
"• A-Class — 10,000","• 60 Base Health — +5,000","• 65 Base Melee — +7,500","• 55 Base Stamina — +2,500","• 40 Mutation Points — +5,000","• MINIMUM SALE PRICE — 30,000",
"**Trading Requirements**",
"• Each qualifying base stat surcharge must be calculated individually.",
"• Mutation surcharges must be calculated separately.",
"• Manually levelled points and imprint bonuses are excluded from the calculation.",
"• Merchants may sell above the calculated minimum price, but never below it.",
"• Merchants must follow breeding line ownership rules.",
"• All creatures must be spayed or neutered before being sold, traded or gifted.",
"• Selling, trading or gifting breeding pairs is strictly prohibited.",
"• Reselling another breeder's line is prohibited.",
"• Exclusive Admin Shop creatures and monthly pack creatures remain protected under the trading rules.",
"“Creature classifications follow the existing WoA Dino Shop tier structure.”",
"“Pricing information is exclusively for approved Runebound Merchants.”",
"Wizards of Ark • Runebound Merchant Council • V1.1"
])},
{ id:"essence", category:"Creature Trading", title:"Shiny Essence Pricing", version:"V1.0", body:make([
"**Minimum points**","• 1st Class — 25,000","• 2nd Class — 20,000","• 3rd Class — 15,000",
"**Classes**",
"**1st Class:** Radioactive, Holographic.",
"**2nd Class:** Colossal, Burning, Frozen, Spectral, Lunar, Psychotropic, Endurance, Rubber, Pygmy, Nightmare.",
"**3rd Class:** Fathomless, Bolstering, Hydrating, Invigorating, Luminous, Obscured, Pyrethrous, Revitalizing, Serene.",
"“If you encounter a Shiny that you do not wish to keep within your tribe, you may choose to extract and sell its Shiny Essence instead of taming the creature.”",
"“All essence sales must comply with the community trading rules.”",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"shiny", category:"Creature Trading", title:"Shiny Creature Pricing", version:"V1.0", body:make([
"“Fully tamed Shiny creatures may be sold provided their stats comply with the approved trading limits.”",
"**Minimum prices**",
"```text",
"Tier       3rd Class   2nd Class   1st Class",
"C-Class    17,000      22,000      27,000",
"B-Class    19,000      24,000      29,000",
"A-Class    25,000      30,000      35,000",
"S-Tier     30,000      35,000      40,000",
"Legendary  35,000      40,000      45,000",
"```",
"**Standard Colour-Only Shinies:** Add 2,000 points to the creature's standard tier price.",
"**Trading Requirements**",
"• All creature stat limits apply.",
"• Sterilisation requirements must be followed.",
"• Shinies exceeding approved stat limits cannot be sold.",
"• Merchants must comply with breeding line ownership rules.",
"Wizards of Ark • Runebound Merchant Council • V1.0"
])},
{ id:"weapons", category:"Crafted Equipment", title:"Crafted Weapons & Tools", version:"V1.0", body:make([
"**Minimum prices**","• Magic Wand — 2,000","• Metal Tool Set — 3,000","• Harpoon Launcher — 600","• Power & Tool Staff Combo — 3,000","• Longneck Rifle — 800","• Metal Sword — 2,400","• Pump Shotgun — 3,000","• Tek Rifle — 3,000","• Chainsaw — 800","• Fabricated Sniper — 800","• Fabricated Crossbow — 800","• Mining Drill — 3,000","• Compound Bow — 800","• Assault Rifle — 600","• Tek Spear — 3,000","• Tek Sword — 3,000",
"**Cursed Variant Surcharge** +600",
"**Requirements**","• Only finished crafted items may be sold.","• Blueprint sales are prohibited.","• All items must comply with approved stat caps.","• Quality-based pricing adjustments may apply.","• Crafting material costs may be charged additionally.","• Admin-exclusive equipment remains prohibited.",
"Wizards of Ark • Runebound Merchant Council • V1.0"
])},
{ id:"armour", category:"Crafted Equipment", title:"Crafted Armour", version:"V1.0", body:make([
"```text","Armour type   Full set   Per piece","Flak          4,000      800","Hazmat        3,000      600","Scuba         3,000      750","Riot          3,000      600","Arctic Scout  2,000      400","Ghillie       2,000      400","Tek           5,000      1,000","```",
"**Cursed Set** +1,000.",
"“The Cursed Variant surcharge is divided proportionately when selling individual pieces.”",
"**Requirements**","• Only finished crafted armour may be sold.","• Armour blueprints cannot be sold.","• All armour must comply with approved stat caps.","• Quality-based pricing adjustments may apply.","• Crafting material costs may be charged additionally.","• WoA-exclusive Wingsuits cannot be sold.",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"saddles", category:"Crafted Equipment", title:"Crafted Saddles", version:"V1.0", body:make([
"**Tier minimums**","• Legendary Tier — 4,000","• Boss Tier — 3,000","• A-Tier — 2,000","• B-Tier — 800","• C-Tier — 400",
"**Approved Saddle Stat Caps**","• Standard: Armour 124, Durability 1,738","• Tek: Armour 223.2, Durability 2,086",
"**Requirements**","• Only finished crafted saddles may be sold.","• Saddle blueprint sales are prohibited.","• Saddles exceeding approved stat caps cannot be sold.","• Quality-based pricing adjustments may apply.","• Crafting material costs may be charged additionally.",
"“Saddle classifications follow the existing WoA Saddle Shop tier structure, with C-Tier covering unlisted standard saddles.”",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"quality", category:"Crafted Equipment", title:"Equipment Quality Pricing", version:"V1.0", body:make([
"**Quality / Minimum Price**","• Below 50% — 25%","• 50% – Below 75% — 50%","• 75% – Below 90% — 75%","• 90% – 100% — 100%","• Above Stat Cap — PROHIBITED",
"**Example – Legendary Saddle; standard minimum price 4,000**","• Below 50% — 1,000","• 50% – Below 75% — 2,000","• 75% – Below 90% — 3,000","• 90% – 100% — 4,000",
"“Quality is determined using the applicable damage or armour stat cap. Durability and crafting costs should also be considered when determining the final sale price.”",
"“These adjustments apply only to finished crafted equipment, not blueprints.”",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"treasure", category:"Items & Supplies", title:"Treasure Items", version:"V1.0", body:make([
"**Minimum**","• Ascendant Treasure Cache Map: each 600, x20 12,000","• Ascendant Dragon Hoard Key: each 500, x20 10,000",
"**Requirements**","• Bundle prices must comply with minimum sale requirements.","• Exclusive Admin Shop bundle rewards remain protected.","• All completed transactions must be recorded.","• Other treasure map qualities require Council pricing approval before being advertised.",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"potions", category:"Items & Supplies", title:"Potion Pricing", version:"V1.0", body:make([
"**Breeding Potions**","• Gender Change 4,000 each / x25 100,000","• Remating 4,000 / 100,000","• Grow Up 3,000 / 75,000",
"**Utility Potions**","• Crafting Skill 200 / 5,000","• Recolour 1,500 / 37,500","• Chibi 1,500 / 37,500","• Insta Tame 3,000 / 75,000",
"**Explorer Potions**","• Speed 2,000 / 50,000","• Radiation Resistance 2,000 / 50,000","• Heat Resistance 2,000 / 50,000","• Cold Resistance 2,000 / 50,000",
"**Requirements**","• All listed prices are minimum sale prices.","• Bulk sales must comply with minimum pricing.","• Admin-exclusive potions cannot be resold.","• All completed transactions must be recorded.",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"traits", category:"Items & Supplies", title:"Creature Trait Pricing", version:"V1.0", body:make([
"**Minimum**","• Tier 1 Trait 1,000","• Tier 2 Trait 2,000","• Tier 3 Trait 4,000","• 5x Tier 3 Traits 15,000","• Premium S-Tier T3 6,000","• Legendary T3 8,000",
"“The five-trait bundle is an approved minimum pricing exception.”",
"**Requirements**","• Traits must be legitimately obtained.","• Admin-exclusive traits cannot be resold.","• All completed transactions must be recorded.",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"mutations", category:"Creature Trading", title:"Mutation Pricing", version:"V1.0", body:make([
"**Mutation stat points / surcharge**","• 0 — No surcharge","• 2–10 — +1,000","• 12–20 — +2,500","• 22–40 — +5,000","• 42–60 — +10,000","• 62–80 — +15,000","• 82–100 — +20,000","• 102+ — Council approval",
"“The mutation surcharge must be added to the creature's minimum tier price.”",
"**Example A-Class Rex**","• Base tier price 10,000","• Mutation stat points 40","• Mutation surcharge 5,000","• Minimum sale price 15,000",
"**Requirements**","• Full mutations permitted up to cluster maximum mutation limit.","• All creatures comply with approved base stat restrictions.","• Mutations originate from merchant's own breeding line.","• Reselling or commercially breeding another merchant's breeding line prohibited.","• Calculate total actual mutation stat points across all attributes, not ancestry mutation counter.","• All sold or gifted creatures spayed or neutered.","• Base stats and mutation stat points disclosed to buyer.","• All sales recorded in Runebound Transaction History channel.","• Protected Admin Shop creatures remain prohibited from community trading.",
"“All listed prices are minimums. Merchants may charge higher prices to reflect the quality and value of their breeding projects.”",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"progression", category:"Items & Supplies", title:"Progression Items", version:"V1.0", body:make([
"• Max Level Up Token 10,000","• Shiny Tracker 30,000",
"**Requirements**","• All listed prices are minimum sale prices.","• Items must be legitimately obtained.","• Admin-exclusive items cannot be resold.","• All completed transactions must be recorded in the Runebound Transaction History channel.",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])},
{ id:"protected", category:"Merchant Rules", title:"Protected & Prohibited Sales", version:"V1.0", body:make([
"**Prohibited**","• Weapon Blueprints","• Armour Blueprints","• Saddle Blueprints","• Tool Blueprints","• 600% Imprinted Supervariants","• Exclusive Monthly Pack Creatures","• WoA-Exclusive Wingsuits","• Admin-Exclusive Items","• Creatures Exceeding Trading Stat Limits","• Equipment Exceeding Approved Stat Caps","• Reselling Another Breeder's Breeding Line",
"**Permitted**","• Compliant creatures","• Compliant fully tamed Shinies","• Shiny Essences","• Crafted weapons and tools","• Crafted armour and saddles","• Approved potions","• Approved treasure maps and keys","• Approved creature traits",
"“All sales remain subject to the Trading & Economy Protection Rules and Runebound Merchant licensing requirements.”",
"“If you are unsure whether an item is permitted for sale, please contact the Council before advertising it.”",
"Wizards of Ark • Runebound Merchant Council • V1.0."
])}
];

const categories = [
{ name:"Creature Trading", emoji:"🐉", ids:["creatures","essence","shiny","mutations"] },
{ name:"Crafted Equipment", emoji:"⚒️", ids:["weapons","armour","saddles","quality"] },
{ name:"Items & Supplies", emoji:"🧪", ids:["treasure","potions","traits","progression"] },
{ name:"Merchant Rules", emoji:"📜", ids:["minimum","protected"] }
];
const button = (label:string,id:string,style=ButtonStyle.Secondary) => new ButtonBuilder().setLabel(label).setCustomId(id).setStyle(style);
export function runeBoundGuideHome() {
  const embed = new EmbedBuilder().setColor(0x7B2CBF).setAuthor({name:"✦ WIZARDS OF ARK  /  RUNEBOUND MERCHANT COUNCIL"})
    .setTitle("📖 RUNEBOUND MERCHANT • PRICING & RULES")
    .setDescription("Browse the approved minimum prices and merchant requirements. Choose a category below. All prices are in in-game points.")
    .addFields(...categories.map(c=>({name:c.emoji+" "+c.name,value:c.ids.map(id=>sections.find(s=>s.id===id)!.title).join(" • "),inline:false})))
    .setFooter({text:"Wizards of Ark • Runebound Merchant Council"});
  return {embeds:[embed],components:[
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button("🐉 Creatures",PREFIX+":category:Creature Trading"),
      button("⚒️ Equipment",PREFIX+":category:Crafted Equipment"),
      button("🧪 Items",PREFIX+":category:Items & Supplies"),
      button("📜 Rules",PREFIX+":category:Merchant Rules")
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button("◀ RuneBound Merchant","woa:realm:runebound",ButtonStyle.Primary))
  ]};
}
export function runeBoundGuideCategory(name:string) {
  const category=categories.find(c=>c.name===name); if(!category) return runeBoundGuideHome();
  const items=category.ids.map(id=>sections.find(s=>s.id===id)!);
  const embed=new EmbedBuilder().setColor(0x7B2CBF).setAuthor({name:"✦ RUNEBOUND MERCHANT • "+category.name.toUpperCase()})
    .setTitle(category.emoji+" "+category.name.toUpperCase())
    .setDescription("Choose a page below to view its complete approved pricing and requirements.\n\n"+items.map((s,i)=>"**"+(i+1)+". "+s.title+"** • "+s.version).join("\n"))
    .setFooter({text:"Wizards of Ark • Runebound Merchant Council"});
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for(let i=0;i<items.length;i+=2) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...items.slice(i,i+2).map(s=>button(s.title,PREFIX+":section:"+s.id))
    ));
  }
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("◀ All Categories",PREFIX),
    button("◀ RuneBound Merchant","woa:realm:runebound",ButtonStyle.Primary)
  ));
  return {embeds:[embed],components:rows};
}
export function runeBoundGuideSection(id:string) {
  const s=sections.find(item=>item.id===id); if(!s) return runeBoundGuideHome();
  const category=categories.find(c=>c.name===s.category)!;
  const index=category.ids.indexOf(s.id);
  const previous=index>0?sections.find(item=>item.id===category.ids[index-1])!:undefined;
  const next=index<category.ids.length-1?sections.find(item=>item.id===category.ids[index+1])!:undefined;
  const embed=new EmbedBuilder().setColor(0x7B2CBF).setAuthor({name:"✦ WIZARDS OF ARK  /  RUNEBOUND MERCHANT COUNCIL"})
    .setTitle(s.title.toUpperCase()).setDescription(s.body)
    .setFooter({text:"Official Council Pricing • "+s.version+" • All prices in in-game points"});
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  if(previous||next) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...(previous?[button("◀ "+previous.title,PREFIX+":section:"+previous.id)]:[]),
    ...(next?[button(next.title+" ▶",PREFIX+":section:"+next.id)]:[])
  ));
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("◀ "+s.category,PREFIX+":category:"+s.category),
    button("⌂ Guide Home",PREFIX),
    button("RuneBound Merchant","woa:realm:runebound",ButtonStyle.Primary)
  ));
  return {embeds:[embed],components:rows};
}
