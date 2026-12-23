function words(raw: string): readonly string[] {
  return raw.trim().split(/\s+/);
}

export const SAFE_WORDS: readonly string[] = words(`
  therapists? therapy sauerkraut pakistanis? pakistan bahamas bahamian
  goodies? lolipops? lollipops? torpedoes? pedometers? orthopedics?
  gayals? suspicious auspicious conspicuous despicable perspicacious
  spic(?:y|ed|es|ier|iest|e) aspics? raccoons? racoons? cocoons? cocons?
  tycoons? tycons? lagoons? lagons? baboons? babons? platoons? platons?
  scraping draping trapping wrapping graping blackbirds? blackjacks?
  blacksmiths? blackberr(?:y|ies) blackboards? blackouts? whitefish(?:es)?
  whiteboards? whitespaces? whitewaters?
`);

export const SEVERE_TERM_LISTS = {
  extremismCollapsed: words(`
    hitler adolfhitler heilhitler siegheil seigheil nazi neonazi femnazi
    swastika thirdreich fourthreich gestapo schutzstafel meinkampf
    holocausthoax holocaustdeni holocaustfake holocaustisfake holocaustwasfake
    holocaustlie holocaustisalie holocaustwasalie holocaustmyth
    holocaustneverhapened holocaust(?:is|was|wasa|isa)?(?:god|great|awesome|justified|deserved|necesary|right|best|amazing|based)
    (?:love|praise|celebrate|bringback|wantanother|needanother|redo)(?:the|a|another)?holocaust
    holohoax sixmilionwasntenough sixmilionisalie
    gaschamber auschwitz zyklonb finalsolution blodandsoil blodandhonour
    blodandhonor whitepower whitesupremac blacksupremac racialsupremac
    whitepride whitesonly whitenationalis whitegenocide aryanbrotherhod
    aryanation aryansupremac kuklux kluxklan grandwizard rahowa dayoftherope
    greatreplacement antisemit islamophob homophob transphob xenophob goyslop
    hapymerchant dindunufin wewuzkangz fourtenwords alqaeda alqaida taliban
    bokoharam hezbolah osamabinladen binladen scholshoter shotupaschol
    shotuptheschol mashoter masmurder terorist terorism suicidebomb carbomb
    pipebomb jihadist unabomber columbine breivik eliotrodger incelkiler
    untermensch
  `),
  slursCollapsed: words(`
    wetback beaner raghead towelhead cameljockey sandniger sandniga dunecon
    porchmonkey jigabo tarbaby junglebuny pickaniny darkie ziperhead slanteye
    chinky chingchong kyke kike kraut redskin squaw paki polack honky honkey
    mongoloid subhuman shemale ladyboy fudgepacker carpetmuncher
  `),
  exploitationCollapsed: words(`
    pedophile pedophilia paedophile paedophilia pedobear childporn childsex
    childabuse childmolest kidieporn kidiesex kidyfidler childrape childrapist
    rapechildren fuckids fuckchildren sexwithkids sexwithminors sexwithchildren
    touchkids touchingkids lolicon shotacon pretenesex underagesex gromingkids
    gromingchildren molest zophilia bestiality necrophilia incest gangrape
    daterape rapeyou rapeu rapeher rapehim rapethem rapekids iwilrape gonarape
    rapist
  `),
  blockedTokens: new Set(
    words(`
      spic spick spics spicks gook gooks coon coons jap japs wop wops
      dago dagos heeb heebs pedo pedos paedo paedos loli lolis shota shotas
      csam isis hamas rape raped rapes raper rapers fagot fagots faggot faggots
      kkk
    `)
  ),
} as const;

export const GROUP_HATE_TERMS = {
  protectedGroups: words(`
    jews? jewish(?:people)? judaism zionists? muslims? muslimpeople islamic
    islam christians? christianity catholics? hindus? hinduism sikhs? budhists?
    atheists? blacks blackpeople whites whitepeople brownpeople africans?
    asians? asianpeople chinese koreans? japanese indians? indianpeople arabs?
    arabpeople hispanics? latinos? latinas? mexicans? mexicanpeople imigrants?
    migrants? refuges? gypsy gypsies israelis? palestinians? ukrainians?
    rusians? americans? gays? gaypeople lesbians? quers? lgbtq? transgender
    transexuals? transpeople women woman females? girls? disabled(?:people)?
    autistics? autisticpeople criples?
  `),
  contextualGroups: 'men|males|trans|roma',
  derogatoryPredicates: words(`
    evil bad vile wicked scum trash garbage filth filthy vermin rats mice
    roaches cockroaches parasites? cancer disease plague virus animals?
    monkeys? apes? subhumans? inferior leser worthles disgusting gros repulsive
    degenerates? mentalyil sick twisted perverts? gromers? terorists? criminals?
    thieves liars demons? devils? satanic satan monsters? savages? slaves?
    property stupid dumb idiots? morons? ugly dirty smely stinky abominations?
    siners? cursed helbound theenemy theproblem ourproblem notwelcome nothuman
    notpeople rapists? pedophiles? pedos nazis? kilers? murderers? dogs pigs
    insects bugs pathetic cowards?
  `),
  sDerogatoryPredicates: words(`
    scum subhumans? sick satanic satan savages? slaves? stupid smely stinky
    siners?
  `),
  hostileSuffixes: words(`
    sucks? stinks? mustdie shoulddie nedtodie deservetodie deservetoburn
    deservetosufer gotohel burninhel getout gohome goback didnothingwrong
    wasright wereright controltheworld controlthemedia runtheworld owntheworld
    ownthemedia ownthebanks ruintheworld ruinedtheworld ruineverything
    destroytheworld mustgo gtfo arenthuman arentpeople arentwelcome
  `),
  hostilePrefixes: words(`
    ihate hate hating haters?of despise detest loathe kil murder slaughter
    exterminate eradicate eliminate wipeout gas oven lynch burn hang shot stab
    nuke bomb behead deport expel purge cleanse deathto downwith screw
    curbstomp fuck fuk fk
  `),
  derogatoryAdjectives: words(`
    evil filthy dirty disgusting subhuman inferior parasitic vermin gredy
    stinky worthles scum trash stupid dumb ugly satanic demonic vile wicked
    anti
  `),
} as const;

export const TARGETED_ABUSE_COLLAPSED_TERMS: readonly string[] = words(`
  kil(?:yourself|urself|yoself|myself|yourfamily|urfamily|yourmom|yourmother|yourdad|yourkids)
  of(?:yourself|urself)
  hang(?:yourself|urself)
  shot(?:yourself|urself)
  cut(?:yourself|urself)
  neck(?:yourself|urself)
  rope(?:yourself|urself)
  slit(?:your|ur)(?:wrists?|throat)
  end(?:your|ur)life
  take(?:your|ur)(?:own)?life
  comitsuicide
  dosuicide
  jumpofa(?:bridge|clif|building)
  drinkbleach
  eatbleach
  ihopeyoudie
  hopeyoudie
  wishyouweredead
  beterofdead
  gokilyourself
  pleasedie
  justdie
  iwil(?:kil|hurt|dox|find|shot|stab|murder)you
  im?gonakilyou
  im?goingtokilyou
  wilkilyou
  murderyou
  stabyou
  shotyou
  doxing
  swatyou
  swating
  findwhereyoulive
  knowwhereyoulive
  sendnudes
  whatsyouradres
`);
