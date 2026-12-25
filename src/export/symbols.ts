/** TeX commands for one character each. When several commands give the same character, the first is the usual one. */
const TABLE = `
alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν
xi ξ pi π varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω
Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Upsilon Υ Phi Φ Psi Ψ Omega Ω
partial ∂ nabla ∇ infty ∞ hbar ℏ ell ℓ Re ℜ Im ℑ wp ℘ aleph ℵ imath ı jmath ȷ prime ′ emptyset ∅ varnothing ∅ angle ∠ triangle △
forall ∀ exists ∃ nexists ∄ neg ¬ lnot ¬ top ⊤ bot ⊥ land ∧ wedge ∧ lor ∨ vee ∨
sum ∑ prod ∏ coprod ∐ int ∫ iint ∬ iiint ∭ oint ∮ bigcup ⋃ bigcap ⋂ bigoplus ⨁ bigotimes ⨂ bigvee ⋁ bigwedge ⋀
pm ± mp ∓ times × div ÷ cdot ⋅ ast ∗ star ⋆ circ ∘ bullet ∙ oplus ⊕ ominus ⊖ otimes ⊗ odot ⊙ dagger † ddagger ‡ setminus ∖ cup ∪ cap ∩ sqcup ⊔ sqcap ⊓
le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ ll ≪ gg ≫ approx ≈ equiv ≡ sim ∼ simeq ≃ cong ≅ propto ∝ leqslant ⩽ geqslant ⩾ lesssim ≲ gtrsim ≳ prec ≺ succ ≻ asymp ≍ doteq ≐ coloneqq ≔ triangleq ≜
in ∈ notin ∉ ni ∋ subset ⊂ subseteq ⊆ supset ⊃ supseteq ⊇ subsetneq ⊊ perp ⟂ parallel ∥ mid ∣ nmid ∤ vdash ⊢ dashv ⊣ models ⊨
to → rightarrow → leftarrow ← gets ← leftrightarrow ↔ uparrow ↑ downarrow ↓ updownarrow ↕ mapsto ↦ hookrightarrow ↪ longrightarrow ⟶ longleftarrow ⟵ longleftrightarrow ⟷ longmapsto ⟼
Rightarrow ⇒ Leftarrow ⇐ Leftrightarrow ⇔ implies ⟹ Longrightarrow ⟹ impliedby ⟸ iff ⟺ Longleftrightarrow ⟺ nearrow ↗ searrow ↘ rightharpoonup ⇀ rightleftharpoons ⇌
ldots … dots … dotsc … dotsb ⋯ dotsm ⋯ cdots ⋯ vdots ⋮ ddots ⋱ therefore ∴ because ∵ square □ Box □ blacksquare ■ checkmark ✓
langle ⟨ rangle ⟩ lfloor ⌊ rfloor ⌋ lceil ⌈ rceil ⌉ Vert ‖ lVert ‖ rVert ‖ surd √
`;

/** Character of each command, such as `α` for `alpha`. */
export const symbols = new Map<string, string>();
/** TeX code of each character that text fonts do not have, for math mode. */
export const mathCharacters = new Map<string, string>([
  ['−', '-'],
  ['·', '\\cdot'],
  ['µ', '\\mu'],
  ['″', "''"],
  ['∙', '\\cdot'],
  ['ℝ', '\\mathbb{R}'],
  ['ℂ', '\\mathbb{C}'],
  ['ℕ', '\\mathbb{N}'],
  ['ℤ', '\\mathbb{Z}'],
  ['ℚ', '\\mathbb{Q}'],
]);
const pairs = TABLE.trim().split(/\s+/);
for (let n = 0; n < pairs.length; n += 2) {
  const [name, character] = [pairs[n]!, pairs[n + 1]!];
  symbols.set(name, character);
  if (!mathCharacters.has(character)) mathCharacters.set(character, `\\${name}`);
}
for (const [digits, mark] of [['⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻', '^'], ['₀₁₂₃₄₅₆₇₈₉₊₋', '_']] as const) {
  [...digits].forEach((digit, n) => mathCharacters.set(digit, `${mark}{${'0123456789+-'[n]}}`));
}
