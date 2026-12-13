"""Membuat ikon PWA dari public/brand/lifloo-logo.webp (logo dengan teks).
Jalankan dari akar repo:  python scripts/make-pwa-icons.py   (butuh Pillow)
Hasil: public/icons/{icon-192,icon-512,maskable-512,apple-touch-icon,icon-32}.png dan public/favicon.ico
"""
from PIL import Image, ImageDraw, ImageFilter

SRC = "public/brand/lifloo-logo.webp"
im = Image.open(SRC).convert("RGB")

# Huruf "L" ada di x 422-848, y 232-718 (diukur). Potong persegi berpusat di L, di atas teks "LIFLOO".
CX, CY, SIDE = 635, 475, 620
crop = im.crop((CX - SIDE // 2, CY - SIDE // 2, CX + SIDE // 2, CY + SIDE // 2))

def save(img, path):
    img.save(path, optimize=True)
    print(path, img.size)

# Ikon biasa: potongan memenuhi seluruh persegi (L ~78% tinggi).
save(crop.resize((512, 512), Image.LANCZOS), "public/icons/icon-512.png")
save(crop.resize((192, 192), Image.LANCZOS), "public/icons/icon-192.png")
save(crop.resize((180, 180), Image.LANCZOS), "public/icons/apple-touch-icon.png")   # iOS membulatkan sudutnya sendiri
save(crop.resize((32, 32), Image.LANCZOS), "public/icons/icon-32.png")

# Maskable (Android memotong lingkaran/squircle): zona aman 80% -> L dikecilkan, latar diperluas dengan blur
# agar tidak ada sambungan yang terlihat.
S = 512
def corner(x0, y0, n=24):
    p = crop.crop((x0, y0, x0 + n, y0 + n)).resize((1, 1), Image.BOX)
    return p.getpixel((0, 0))
c = SIDE - 24
tl, tr, bl, br = corner(0, 0), corner(c, 0), corner(0, c), corner(c, c)
grad = Image.new("RGB", (2, 2))
grad.putpixel((0, 0), tl); grad.putpixel((1, 0), tr); grad.putpixel((0, 1), bl); grad.putpixel((1, 1), br)
bg = grad.resize((S, S), Image.BICUBIC)          # gradasi halus dari warna sudut (tanpa cahaya huruf L)
fg_side = int(S * 0.72)
fg = crop.resize((fg_side, fg_side), Image.LANCZOS)
mask = Image.new("L", (fg_side, fg_side), 0)
ImageDraw.Draw(mask).rounded_rectangle((10, 10, fg_side - 10, fg_side - 10), radius=30, fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(14))
off = (S - fg_side) // 2
bg.paste(fg, (off, off), mask)
save(bg, "public/icons/maskable-512.png")

# favicon.ico (16/32/48)
crop.resize((64, 64), Image.LANCZOS).save("public/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("public/favicon.ico")
