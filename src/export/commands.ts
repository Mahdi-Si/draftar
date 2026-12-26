/**
 * The commands that a formula or a bibliography can use in the exported LaTeX: those that MathJax knows and
 * that LaTeX has with the packages of the export. None of them reads or writes a file, builds the name of
 * another command, or changes the meaning of a character.
 */
export const COMMANDS = new Set(
  `
AA aa above abovewithdelims Aboxed acute adjustlimits AE ae aleph allowbreak alpha amalg And angle approx Approxcolon approxcolon approxeq arccos
arcsin arctan arg array ArrowBetweenLines arrowvert Arrowvert ast asymp atop atopwithdelims b backepsilon backprime backsim backsimeq backslash bar
barwedge Bbb Bbbk bcancel because beta beth between bf Big big bigcap bigcirc bigcup Bigg bigg Biggl biggl Biggm biggm Biggr biggr Bigl bigl Bigm bigm
bigodot bigoplus bigotimes Bigr bigr bigsqcup bigstar bigtimes bigtriangledown bigtriangleup biguplus bigvee bigwedge binom blacklozenge blacksquare
blacktriangle blacktriangledown blacktriangleleft blacktriangleright bm bmod boldsymbol bot bowtie Box boxdot boxed boxminus boxplus boxtimes brace
bracevert brack break breve buildrel bullet Bumpeq bumpeq c cal cancel cancelto Cap cap cases cdot cdotp cdots ce centerdot cfrac check checkmark chi
choose circ circeq circlearrowleft circlearrowright circledast circledcirc circleddash circledR circledS clap clubsuit colon Colonapprox colonapprox
Colondash colondash Coloneq coloneq Coloneqq coloneqq Colonsim colonsim complement cong coprod cos cosh cot coth cr cramped crampedclap crampedllap
crampedrlap crampedsubstack csc Cup cup curlyeqprec curlyeqsucc curlyvee curlywedge curvearrowleft curvearrowright d dagger daleth Dashcolon dashcolon
dashleftarrow dashrightarrow dashv dbinom dblcolon ddagger ddddot dddot ddot ddots deg Delta delta det dfrac DH dh diagdown diagup Diamond diamond
diamondsuit digamma dim displaylines displaystyle div divideontimes DJ dj dot Doteq doteq doteqdot dotplus dots dotsb dotsc dotsi dotsm dotso
doublebarwedge doublecap doublecup downarrow Downarrow downdownarrows downharpoonleft downharpoonright ell emph emptyset enspace ensuremath epsilon
eqcirc Eqcolon eqcolon Eqqcolon eqqcolon eqref eqsim eqslantgtr eqslantless equiv eta eth exists exp fallingdotseq fbox Finv flat footnotesize forall
frac frak framebox frown Game Gamma gamma gcd ge genfrac geq geqq geqslant gets gg ggg gggtr gimel gnapprox gneq gneqq gnsim goodbreak grave gtrapprox
gtrdot gtreqless gtreqqless gtrless gtrsim gvertneqq H hat hbar hbox heartsuit hfil hfill hline hom hookleftarrow hookrightarrow hphantom hskip hslash
hspace Huge huge i idotsint iff iiiint iiint iint Im imath impliedby implies in inf infty injlim int intercal intop iota it j jmath Join k kappa ker
kern L l Lambda lambda land langle LARGE Large large LaTeX lbrace lbrack lceil ldotp ldots le leadsto left Leftarrow leftarrow leftarrowtail
leftharpoondown leftharpoonup leftleftarrows Leftrightarrow leftrightarrow leftrightarrows leftrightharpoons leftrightsquigarrow leftroot
leftthreetimes leq leqq leqslant lessapprox lessdot lesseqgtr lesseqqgtr lessgtr lesssim lfloor lg lgroup lhd lim liminf limits limsup ll llap
llcorner Lleftarrow lll llless lmoustache ln lnapprox lneq lneqq lnot lnsim log Longleftarrow longleftarrow Longleftrightarrow longleftrightarrow
longmapsto Longrightarrow longrightarrow looparrowleft looparrowright lor lower lozenge lrcorner Lsh ltimes lvert lVert lvertneqq makebox maltese
mapsto mathbb mathbf mathbin mathcal mathchoice mathclap mathclose mathfrak mathinner mathit mathllap mathmakebox mathmbox mathnormal mathop mathopen
mathord mathpunct mathrel mathring mathrlap mathrm mathscr mathsf mathstrut mathtt matrix max mbox measuredangle mho mid middle min mit mkern mod
models MoveEqLeft moveleft moveright mp mskip mspace MTFlushSpaceAbove MTFlushSpaceBelow mu multimap nabla natural ncong ndownarrow ne nearrow neg
negmedspace negthickspace negthinspace neq newline nexists NG ng ngeq ngeqq ngeqslant ngtr ni nLeftarrow nleftarrow nLeftrightarrow nleftrightarrow
nleq nleqq nleqslant nless nmid nobreak nobreakspace nolimits nonscript nonumber normalsize not notag notin nparallel nprec npreceq nRightarrow
nrightarrow nshortmid nshortparallel nsim nsubseteq nsubseteqq nsucc nsucceq nsupseteq nsupseteqq ntriangleleft ntrianglelefteq ntriangleright
ntrianglerighteq nu nuparrow nVDash nVdash nvDash nvdash nwarrow O o odot OE oe oint ointop Omega omega ominus operatorname oplus ordinarycolon oslash
otimes over overbrace overbracket overleftarrow overleftrightarrow overline overrightarrow overset overunderset overwithdelims owns P parallel parbox
partial perp phantom Phi phi Pi pi pitchfork pm pmatrix pmb pmod pod Pr prec precapprox preccurlyeq preceq precnapprox precneqq precnsim precsim
prescript prime prod projlim propto Psi psi qquad quad r raise rangle rbrace rbrack rceil Re ref refeq restriction rfloor rgroup rhd rho right
Rightarrow rightarrow rightarrowtail rightharpoondown rightharpoonup rightleftarrows rightleftharpoons rightrightarrows rightsquigarrow
rightthreetimes risingdotseq rlap rm rmoustache root Rrightarrow Rsh rtimes rule rvert rVert S scriptscriptstyle scriptsize scriptstyle searrow sec
setminus sf sharp shortmid shortparallel shortvdotswithin shoveleft shoveright sideset Sigma sigma sim Simcolon simcolon simeq sin sinh skew slash
small smallfrown smallint smallsetminus smallsmile smash smile space spadesuit sphericalangle splitdfrac splitfrac sqcap sqcup sqrt sqsubset
sqsubseteq sqsupset sqsupseteq square SS ss stackrel star strut Subset subset subseteq subseteqq subsetneq subsetneqq substack succ succapprox
succcurlyeq succeq succnapprox succneqq succnsim succsim sum sup Supset supset supseteq supseteqq supsetneq supsetneqq surd swarrow t tag tan tanh tau
tbinom TeX text textacutedbl textasciiacute textasciibreve textasciicaron textasciicircum textasciidieresis textasciigrave textasciimacron
textasciitilde textasteriskcentered textbackslash textbaht textbar textbardbl textbf textbigcircle textblank textborn textbraceleft textbraceright
textbrokenbar textbullet textcelsius textcent textcentoldstyle textcircledP textcolonmonetary textcompwordmark textcopyleft textcopyright textcurrency
textdagger textdaggerdbl textdegree textdied textdiscount textdiv textdivorced textdollar textdollaroldstyle textdong textdownarrow texteightoldstyle
textellipsis textemdash textendash textestimated texteuro textexclamdown textfiveoldstyle textflorin textfouroldstyle textfractionsolidus textgravedbl
textgreater textguarani textinterrobang textinterrobangdown textit textlangle textlbrackdbl textleftarrow textless textlira textlnot textlquill
textmarried textmd textmho textminus textmu textmusicalnote textnaira textnineoldstyle textnormal textnumero textohm textonehalf textoneoldstyle
textonequarter textonesuperior textopenbullet textordfeminine textordmasculine textparagraph textperiodcentered textpertenthousand textperthousand
textpeso textpm textquestiondown textquotedblleft textquotedblright textquoteleft textquoteright textquotesingle textrangle textrbrackdbl textrecipe
textreferencemark textregistered textrightarrow textrm textrquill textsc textsection textservicemark textsevenoldstyle textsf textsixoldstyle textsl
textsterling textstyle textsubscript textsuperscript textsurd textthreeoldstyle textthreequarters textthreesuperior texttildelow texttimes
texttrademark texttt texttwooldstyle texttwosuperior textunderscore textup textuparrow textvisiblespace textwon textyen textzerooldstyle tfrac TH th
therefore Theta theta thickapprox thicksim thinspace tilde times tiny to top triangle triangledown triangleleft trianglelefteq triangleq triangleright
trianglerighteq tt twoheadleftarrow twoheadrightarrow u ulcorner underbrace underbracket underleftarrow underleftrightarrow underline underrightarrow
underset unlhd unrhd uparrow Uparrow updownarrow Updownarrow upharpoonleft upharpoonright uplus uproot Upsilon upsilon upuparrows urcorner v varDelta
varepsilon varGamma varinjlim varkappa varLambda varliminf varlimsup varnothing varOmega varPhi varphi varPi varpi varprojlim varpropto varPsi varrho
varSigma varsigma varsubsetneq varsubsetneqq varsupsetneq varsupsetneqq varTheta vartheta vartriangle vartriangleleft vartriangleright varUpsilon
varXi vbox vcenter Vdash vDash vdash vdots vdotswithin vec vee veebar vert Vert vphantom vtop Vvdash wedge widehat widetilde wp wr xcancel
xhookleftarrow xhookrightarrow Xi xi xLeftarrow xleftarrow xleftharpoondown xleftharpoonup xLeftrightarrow xleftrightarrow xleftrightharpoons
xLongleftarrow xlongleftarrow xLongrightarrow xlongrightarrow xmapsto xmathstrut xRightarrow xrightarrow xrightharpoondown xrightharpoonup
xrightleftharpoons yen zeta
`
    .trim()
    .split(/\s+/),
);

/** The environments that can stand inside a display formula. Each can have a star. */
export const ENVIRONMENTS = new Set(
  `
Bmatrix Bsmallmatrix Vmatrix Vsmallmatrix aligned alignedat array bmatrix bsmallmatrix cases crampedsubarray dcases drcases gathered lgathered matrix
multlined pmatrix psmallmatrix rcases rgathered smallmatrix split spreadlines subarray vmatrix vsmallmatrix
`
    .trim()
    .split(/\s+/),
);
