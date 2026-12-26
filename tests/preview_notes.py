"""Deterministic notes for preview timing and scroll-position checks."""

FORMULAS = [
    r'E=mc^2', r'p=mv', r'F=ma', r'\vec F=m\vec a', r'\frac{d}{dt}\vec p', r'\int_a^b f(x)\,dx',
    r'\sin^2 x + \cos^2 x=1', r'\alpha+\beta', r'\sqrt{2gh}', r'\lambda=\frac{h}{p}',
    r'\frac{1}{2}mv^2', r'\Delta x', r'\omega=2\pi f', r'\frac{1}{n}\sum_{i=1}^n x_i',
    r'\lim_{x\to0}\frac{\sin x}{x}', r'\sqrt{x^2+y^2}', r'\epsilon_0', r'\sigma^2',
    r'\theta', r'\nabla\cdot \vec E', r'\oint \vec E\cdot d\vec S', r'\left|a-b\right|',
    r'\frac{\partial f}{\partial x}', r'\nabla^2 f', r'\frac{d^2x}{dt^2}+\omega^2 x=0',
    r'\log_2 n', r'\binom{n}{k}', r'\begin{pmatrix}a&b\\c&d\end{pmatrix}', r'e^{i\pi}+1=0',
    r'\sum_{n=1}^{\infty}\frac{1}{n^2}', r'\int_0^\infty e^{-t}\,dt', r'\sqrt[3]{y}',
]


def note(kind, rep, rows=125):
    out = ["start"]
    for i in range(rows):
        n = str(1000 + rep * 150 + i)
        pos = i + rep * 5
        formula = FORMULAS[pos % len(FORMULAS)]
        if kind == "dense":
            row = "Line $x_{" + n + "}+y$ and $z_{" + n + "}-w$ text"
        elif kind == "mixed":
            row = "Line " + str(i) + " $x_{" + n + "}+y$ text\n\n$$\\frac{a+" + n + "}{b}+z^2$$\n"
        elif kind == "block":
            row = "$$" + formula + "$$\n"
        elif kind == "matrix":
            row = r"$$\begin{pmatrix}a&b&" + n + r"\\c&d&z\end{pmatrix}$$" + "\n"
        elif kind == "varied":
            row = "Line $" + formula + "$ text\n"
        elif kind == "study":
            row = f"第 {i+1} 个推导中，考虑 ${formula}$。在给定的坐标系和初始条件下，先检查变量的单位，然后比较以下两个量。\n"
            if i % 3 == 0:
                row += "\n$$" + FORMULAS[(pos + 10) % len(FORMULAS)] + "$$\n"
        elif kind == "repeat":
            row = "Here $a$ and $b$ form $c$."
        else:
            raise ValueError(kind)
        out.append(row)
    return "\n".join(out) + "\nend"
