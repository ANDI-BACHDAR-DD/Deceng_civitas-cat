"""Draws the example documents in public/contoh. Everything on them is invented, and each says so.

The identity card is a plain table on purpose: it must be readable as one, without looking like a real one.
Run: python3 scripts/make-samples.py   (needs Pillow and the Liberation fonts)
"""
import io, math, random, pathlib
from PIL import Image, ImageDraw, ImageFont

OUT = pathlib.Path(__file__).parent.parent / "public" / "contoh"
FONT = "/usr/share/fonts/truetype/liberation/"
f = lambda size, name="LiberationSerif-Regular": ImageFont.truetype(f"{FONT}{name}.ttf", size)
SANS, BOLD, SBOLD = "LiberationSans-Regular", "LiberationSans-Bold", "LiberationSerif-Bold"
INK, BLUE = (28, 28, 32), (32, 52, 140)
random.seed(7)

def scan(img, angle=0.35):
    """The slight tilt and grain of a scanner."""
    img = img.rotate(angle, resample=Image.BICUBIC, fillcolor=(250, 250, 248))
    noise = Image.effect_noise(img.size, 9).convert("RGB")
    return Image.blend(img, noise, 0.035)

def mark(d, size, text="CONTOH, BUKAN DOKUMEN ASLI"):
    w, h = size
    d.text((w / 2, h - 26), text, font=f(20, BOLD), fill=(170, 60, 60), anchor="mm")

def signature(d, x, y, scale=1.0, color=BLUE):
    pts = [(x + scale * (t * 2.1), y + scale * (34 * math.sin(t / 6.5) * math.exp(-t / 90) + 13 * math.sin(t / 2.2))) for t in range(0, 118)]
    d.line(pts, fill=color, width=4, joint="curve")
    d.line([(x - 6 * scale, y + 30 * scale), (x + 262 * scale, y + 14 * scale)], fill=color, width=4)

def seal(d, x, y, s=170):
    """A stand-in for an electronic duty stamp. It copies nothing of the real one."""
    d.rectangle([x, y, x + s, y + s], fill=(236, 244, 250), outline=(40, 90, 140), width=4)
    d.text((x + s / 2, y + 20), "e-METERAI", font=f(22, BOLD), fill=(40, 90, 140), anchor="mm")
    n, c = 13, 7
    ox, oy = x + (s - n * c) / 2, y + 38
    for i in range(n):
        for j in range(n):
            if random.random() < 0.5: d.rectangle([ox + i * c, oy + j * c, ox + i * c + c - 1, oy + j * c + c - 1], fill=(30, 40, 60))
    d.text((x + s / 2, y + s - 22), "10000 CONTOH", font=f(18, BOLD), fill=(40, 90, 140), anchor="mm")

def card(path, name):
    w, h = 1012, 638
    img = Image.new("RGB", (w, h), (229, 240, 246)); d = ImageDraw.Draw(img)
    d.rectangle([0, 0, w, 92], fill=(0, 101, 143))
    d.text((w / 2, 46), "KARTU IDENTITAS CONTOH", font=f(38, BOLD), fill="white", anchor="mm")
    rows = [("Nomor", "0000 0000 0000 0000"), ("Nama", name), ("Tempat, tanggal lahir", "Yogyakarta, 14-05-2001"), ("Jenis kelamin", "Laki-laki"), ("Alamat", "Jalan Contoh Nomor 1"), ("Kota", "Yogyakarta"), ("Pekerjaan", "Belum bekerja")]
    for i, (k, v) in enumerate(rows):
        y = 132 + i * 58
        d.text((48, y), k, font=f(27, SANS), fill=(70, 80, 90)); d.text((370, y), v, font=f(29, BOLD), fill=INK)
    d.rectangle([762, 150, 952, 400], fill=(196, 214, 224)); d.ellipse([817, 190, 897, 270], fill=(150, 172, 186)); d.pieslice([782, 290, 932, 480], 180, 360, fill=(150, 172, 186))
    mark(d, (w, h))
    img = Image.blend(scan(img, 0.25), Image.effect_noise((w, h), 14).convert("RGB"), 0.03)
    q = 95
    while True:
        b = io.BytesIO(); img.save(b, "JPEG", quality=q)
        if b.tell() <= 190_000: break
        q -= 2
    path.write_bytes(b.getvalue())

def pdf(path, pages):
    pages[0].save(path, "PDF", resolution=150, save_all=True, append_images=pages[1:], quality=78)

def transcript(path, name):
    w, h = 1240, 1754
    img = Image.new("RGB", (w, h), (253, 253, 251)); d = ImageDraw.Draw(img)
    d.text((w / 2, 110), "UNIVERSITAS CONTOH NUSANTARA", font=f(42, SBOLD), fill=INK, anchor="mm")
    d.text((w / 2, 160), "FAKULTAS TEKNIK", font=f(28), fill=INK, anchor="mm"); d.line([(90, 200), (w - 90, 200)], fill=INK, width=3)
    d.text((w / 2, 250), "TRANSKRIP NILAI AKADEMIK", font=f(34, SBOLD), fill=INK, anchor="mm")
    for i, (k, v) in enumerate([("Nama", name), ("Nomor mahasiswa", "19/000000/TK/00000"), ("Jenjang", "Sarjana (S-1)"), ("Program studi", "Teknologi Informasi"), ("Tanggal lulus", "21 Agustus 2023")]):
        d.text((110, 310 + i * 42), k, font=f(26), fill=INK); d.text((400, 310 + i * 42), f":  {v}", font=f(26, SBOLD), fill=INK)
    head = 550; cols = [110, 190, 860, 980, 1130]
    for x, t in zip(cols, ["No", "Mata kuliah", "SKS", "Nilai", ""]): d.text((x, head), t, font=f(25, SBOLD), fill=INK)
    d.line([(100, head + 38), (w - 100, head + 38)], fill=INK, width=2)
    courses = [("Dasar Pemrograman", 4, "A"), ("Matematika Diskrit", 3, "A-"), ("Kalkulus", 3, "B+"), ("Struktur Data", 4, "A"), ("Basis Data", 3, "A"), ("Jaringan Komputer", 3, "A-"), ("Sistem Operasi", 3, "B+"), ("Rekayasa Perangkat Lunak", 3, "A"), ("Statistika", 3, "B+"), ("Keamanan Informasi", 3, "A-"), ("Interaksi Manusia dan Komputer", 3, "A"), ("Kecerdasan Buatan", 3, "A-"), ("Pemrograman Web", 3, "A"), ("Manajemen Proyek TI", 3, "A"), ("Kerja Praktik", 2, "A"), ("Pendidikan Pancasila", 2, "A"), ("Bahasa Indonesia", 2, "A"), ("Tugas Akhir", 6, "A")]
    for i, (c, s, g) in enumerate(courses):
        y = head + 54 + i * 40
        for x, t in zip(cols, [str(i + 1), c, str(s), g]): d.text((x, y), t, font=f(25), fill=INK)
    y = head + 74 + len(courses) * 40
    d.line([(100, y - 8), (w - 100, y - 8)], fill=INK, width=2)
    d.text((110, y + 8), "Indeks Prestasi Kumulatif (IPK): 3,71 dari 4,00", font=f(28, SBOLD), fill=INK)
    d.text((820, y + 90), "Yogyakarta, 28 Agustus 2023", font=f(25), fill=INK); d.text((820, y + 126), "Dekan,", font=f(25), fill=INK)
    signature(d, 830, y + 200, 0.95); d.text((820, y + 262), "Dr. Contoh Wijaya, M.T.", font=f(25, SBOLD), fill=INK)
    mark(d, (w, h)); pdf(path, [scan(img)])

def letter(path, name, agency, statement, covered):
    w, h = 1240, 1754
    img = Image.new("RGB", (w, h), (253, 253, 251)); d = ImageDraw.Draw(img); y = 110
    def para(text, bold=False, gap=18, indent=0):
        nonlocal y
        line = ""; font = f(26, SBOLD if bold else "LiberationSerif-Regular")
        for word in text.split():
            if d.textlength(line + " " + word, font=font) > w - 240 - indent: d.text((120 + indent, y), line, font=font, fill=INK); y += 37; line = word
            else: line = (line + " " + word).strip()
        d.text((120 + indent, y), line, font=font, fill=INK); y += 37 + gap
    d.text((w - 120, y), "Yogyakarta, 5 Desember 2026", font=f(26), fill=INK, anchor="ra"); y += 60
    para("Hal: Surat Lamaran" + (" dan Pernyataan" if statement else ""), gap=26)
    para("Yth.", gap=0)
    for line in agency: para(line, bold=True, gap=0)
    para("di Jakarta", gap=30)
    para("Dengan hormat, yang bertanda tangan di bawah ini:", gap=8)
    for k, v in [("Nama", name), ("Tempat, tanggal lahir", "Yogyakarta, 14 Mei 2001"), ("Pendidikan", "S-1 Teknologi Informasi"), ("Jabatan dilamar", "Pranata Komputer Ahli Pertama")]:
        d.text((160, y), k, font=f(26), fill=INK); d.text((470, y), f":  {v}", font=f(26), fill=INK); y += 38
    y += 18
    para("mengajukan lamaran untuk mengikuti seleksi pengadaan Pegawai Negeri Sipil pada instansi tersebut.")
    if statement:
        para("Bersama ini saya menyatakan dengan sebenarnya bahwa saya:", gap=6)
        for i, s in enumerate(["tidak pernah dipidana penjara berdasarkan putusan pengadilan yang berkekuatan hukum tetap;", "tidak pernah diberhentikan dengan tidak hormat dari instansi pemerintah maupun swasta;", "tidak berkedudukan sebagai calon ASN, PNS, prajurit TNI, atau anggota Polri;", "tidak menjadi anggota atau pengurus partai politik; dan", "bersedia ditempatkan di seluruh wilayah Negara Kesatuan Republik Indonesia."], 1):
            d.text((130, y), f"{i}.", font=f(26), fill=INK); para(s, gap=2, indent=45)
        y += 16
        para("Pernyataan ini saya buat dengan sungguh-sungguh. Apabila di kemudian hari tidak benar, saya bersedia menerima akibatnya sesuai peraturan yang berlaku.")
    para("Demikian surat ini saya sampaikan. Atas perhatiannya saya ucapkan terima kasih.", gap=44)
    d.text((760, y), "Hormat saya,", font=f(26), fill=INK)
    if covered: seal(d, 740, y + 42); signature(d, 770, y + 125)
    else: seal(d, 500, y + 42); signature(d, 760, y + 120)
    d.text((760, y + 226), name, font=f(26, SBOLD), fill=INK)
    mark(d, (w, h)); pdf(path, [scan(img, -0.3)])

OUT.mkdir(parents=True, exist_ok=True)
MINISTRY = ["Menteri Pendidikan Tinggi, Sains, dan Teknologi", "Republik Indonesia"]
card(OUT / "ktp.jpg", "ANDI PRATAMA")
transcript(OUT / "transkrip.pdf", "Andi Pratama")
transcript(OUT / "transkrip-bermasalah.pdf", "Andi Pratomo")
letter(OUT / "surat-lamaran.pdf", "Andi Pratama", MINISTRY, statement=True, covered=False)
letter(OUT / "surat-lamaran-bermasalah.pdf", "Andi Pratama", ["Kepala Badan Pusat Statistik"], statement=False, covered=True)
