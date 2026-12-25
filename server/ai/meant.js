// Whether somebody asked for an action in their own words. It only decides after the model has read a text
// of a stranger, because such a text can talk a model into another action than the one that was asked for.

/** In English, Hindi in both scripts, Spanish, Portuguese, French and German. Whoever writes in another
 * language is asked for the number of the agent, and then no text of a stranger is needed.
 * @type {Record<string, RegExp>} */
const WORDS = {
  lend: /\b(lend|deposit|supply|jama|prestar|presta|depositar|deposita|emprestar|prêter|prête|déposer|dépose|verleihen|leihen|einzahlen)\b|जमा|उधार दे/iu,
  withdraw:
    /\b(withdraw|take out|nikal\w*|nikaal\w*|retirar|retira|sacar|retirer|retire|abheben|auszahlen)\b|निकाल/iu,
  register:
    /\b(register|sign up|create|panjikar\w*|registrar|registra|enregistrer|enregistre|registrieren|registriere)\b|पंजीक|रजिस्टर/iu,
  draw: /\b(draw|borrow|udhaa?r|loan lena|disponer|tomar|sacar|emprunter|emprunte|tirer|ziehen|abrufen|ausleihen)\b|उधार|निकाल/iu,
  repay:
    /\b(repay|pay back|pay off|chuka\w*|wapas|vapas|devolver|reembolsar|pagar|paga|rembourser|rembourse|zurückzahlen|tilgen)\b|चुका|वापस/iu,
  sponsor:
    /\b(sponsor|back|invite|vouch|patrocinar|patrocina|avalar|apoiar|parrainer|parraine|bürgen|sponsern)\b|स्पॉन्सर|प्रायोज/iu,
  open_seat: /\b(seat|asiento|assento|siège|sitz)\b|सीट/iu,
  lock_collateral:
    /\b(collateral|lock|pledge|girvi|garantía|garantia|colateral|garantie|sicherheit|pfand)\b|गिरवी|कोलैटरल/iu,
  stake: /\bstak(e|ing)\b|स्टेक/iu,
  unstake: /\bunstak(e|ing)\b|अनस्टेक/iu,
  claim:
    /\b(claim|collect|reclamar|reclama|cobrar|reivindicar|réclamer|réclame|abholen|einfordern)\b|क्लेम/iu,
  buy_gpu:
    /\b(buy|rent|purchase|order|get|khar(ee|i)d\w*|comprar|compra|alquilar|alugar|acheter|achète|louer|kaufen|kaufe|mieten)\b|खरीद|ख़रीद/iu,
};

/** @param {string} action @param {string} words everything the user wrote */
export const isMeant = (action, words) => WORDS[action]?.test(words.normalize('NFC')) ?? false;
