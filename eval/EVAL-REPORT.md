# Tillora mini-eval — parser pesanan Bahasa Indonesia

Tanggal run lokal: 2026-12-22. Katalog: 21 menu demo, 5 pelanggan contoh. Kasus: 36 kalimat.

| Jalur | Kasus persis | Presisi SKU | Recall SKU | Akurasi qty | Halusinasi harga | Latensi rata-rata | Latensi p95 |
|---|---|---|---|---|---|---|---|
| Parser lokal deterministik | 36/36 (100.0%) | 100.0% | 100.0% | 100.0% | 0 | 0.41 ms | 1.09 ms |
| Nebius Nemotron raw (tanpa guardrail) | 26/36 (72.2%) | 90.7% | 94.2% | — | 0 (model hanya memilih SKU) | 2464 ms | 2683 ms |
| Nebius Nemotron + guardrail Tillora | 32/36 (88.9%) | 92.9% | 100.0% | — | 0 (harga dari katalog) | 2464 ms | 2683 ms |

Run live Nebius 22 Des 2026: 36/36 panggilan berhasil, model nvidia/Nemotron-3_5-Lightning via Token Factory, temperature 0, prompt produksi yang sama. Latensi eval harness rata-rata 2.46 dtk, p95 2.68 dtk (termasuk proxy VM; di HP produksi warm terukur 0.5-0.8 dtk; cold/first parse bisa beberapa detik (~9 dtk teramati di run demo terekam, dalam budget 12 dtk)). Baris raw dan +guardrail memakai panggilan model yang sama (guardrail = post-processing lokal), jadi latensinya identik by construction, bukan dua run terpisah. Miss raw: kroisan->Almond Croissant, cinnamon roll->Air Mineral, banana bread->Cinnamon Roll, donat->Croissant, roti ambigu ditebak, qty di atas stok tidak dibatasi, nama pelanggan tidak persis. Guardrail memperbaiki stok/ambiguitas/pelanggan (32/36); 4 miss pada run itu adalah item ekstra salah dari AI. Run ini mendahului fix v60/v61 (item ekstra AI tanpa bukti leksikal di kalimat kasir kini dibuang, teruji regresi). Eval live Nebius belum di-run ulang setelah fix itu, jadi 32/36 tetap angka historis terukur — tidak ada klaim skor membaik. Parser lokal tetap 36/36 pada kasus yang sama, jadi AI dipakai untuk variasi bahasa baru + Copilot, bukan menggantikan guardrail.

Catatan jujur: kasus ditulis tim Tillora sendiri (bukan benchmark pihak ketiga). Run pertama 34/36; dua miss nyata (donat cokelat salah menu, qty dua gelas hilang) diperbaiki di parser, lalu run ulang 36/36. Angka ini bukti guardrail bekerja pada kasus ini, bukan klaim akurasi umum.

Harga tidak pernah ditulis AI/parser: harga item selalu diambil dari katalog (kode SKU saja yang dipilih), jadi halusinasi harga struktural 0 di jalur lokal.

## Per kasus

| # | Kalimat | Diharapkan | Hasil lokal | Persis |
|---|---|---|---|---|
| 1 | 2 kopi susu, 1 croissant buat Bu Rina | [["BRV-001",2],["BRV-014",1]] | [["BRV-001",2],["BRV-014",1]] | ya |
| 2 | dua kopi susu gula aren dan satu matcha latte | [["BRV-001",2],["BRV-032",1]] | [["BRV-001",2],["BRV-032",1]] | ya |
| 3 | satu kroisan | [["BRV-014",1]] | [["BRV-014",1]] | ya |
| 4 | 3 croissants | [["BRV-014",3]] | [["BRV-014",3]] | ya |
| 5 | kopi susu 2 | [["BRV-001",2]] | [["BRV-001",2]] | ya |
| 6 | cinnamon roll 3 | [["BRV-021",3]] | [["BRV-021",3]] | ya |
| 7 | 1 americano, 2 kentang goreng untuk Pak Dedi | [["BRV-003",1],["SNK-001",2]] | [["BRV-003",1],["SNK-001",2]] | ya |
| 8 | espresso satu, air mineral dua | [["BRV-002",1],["MNM-600",2]] | [["BRV-002",1],["MNM-600",2]] | ya |
| 9 | 2 cafe latte + 1 cheese danish | [["BRV-004",2],["BKR-003",1]] | [["BRV-004",2],["BKR-003",1]] | ya |
| 10 | cappuccino 2, banana bread 1 buat Sari | [["BRV-005",2],["BKR-002",1]] | [["BRV-005",2],["BKR-002",1]] | ya |
| 11 | satu cokelat panas dan satu pain au chocolat | [["BRV-006",1],["BKR-001",1]] | [["BRV-006",1],["BKR-001",1]] | ya |
| 12 | red velvet latte 2 | [["BRV-007",2]] | [["BRV-007",2]] | ya |
| 13 | almond croissant 1, kopi susu 1 | [["BKR-004",1],["BRV-001",1]] | [["BKR-004",1],["BRV-001",1]] | ya |
| 14 | chicken wings 2, dimsum ayam 1 untuk Budi | [["SNK-002",2],["SNK-006",1]] | [["SNK-002",2],["SNK-006",1]] | ya |
| 15 | pisang goreng keju 3 | [["SNK-003",3]] | [["SNK-003",3]] | ya |
| 16 | roti bakar cokelat keju 2 | [["SNK-004",2]] | [["SNK-004",2]] | ya |
| 17 | singkong keju satu, kopi susu satu | [["SNK-005",1],["BRV-001",1]] | [["SNK-005",1],["BRV-001",1]] | ya |
| 18 | susu 2 | [["BRV-001",2]] | [["BRV-001",2]] | ya |
| 19 | roti 2 | [] | [] | ya |
| 20 | 1 roti, 1 kopi susu | [["BRV-001",1]] | [["BRV-001",1]] | ya |
| 21 | dua donat | [] | [] | ya |
| 22 | 1 kopi susu, 1 donat cokelat | [["BRV-001",1]] | [["BRV-001",1]] | ya |
| 23 | 10 croissant mentega | [["BRV-014",4]] | [["BRV-014",4]] | ya |
| 24 | 999 kopi susu | [["BRV-001",24]] | [["BRV-001",24]] | ya |
| 25 | kopi susu dua gelas | [["BRV-001",2]] | [["BRV-001",2]] | ya |
| 26 | 2x matcha latte | [["BRV-032",2]] | [["BRV-032",2]] | ya |
| 27 | matcha latte x2 | [["BRV-032",2]] | [["BRV-032",2]] | ya |
| 28 | tiga kentang goreng, dua air mineral buat Maya | [["SNK-001",3],["MNM-600",2]] | [["SNK-001",3],["MNM-600",2]] | ya |
| 29 | 1 espresso lalu 1 croissant lalu 1 americano | [["BRV-002",1],["BRV-014",1],["BRV-003",1]] | [["BRV-002",1],["BRV-014",1],["BRV-003",1]] | ya |
| 30 | kopi susu 1 croissant 1 | [["BRV-001",1],["BRV-014",1]] | [["BRV-001",1],["BRV-014",1]] | ya |
| 31 | 2 kopi 1 croissant untuk Ibu Rina | [["BRV-001",2],["BRV-014",1]] | [["BRV-001",2],["BRV-014",1]] | ya |
| 32 | satu latte | [["BRV-004",1]] | [["BRV-004",1]] | ya |
| 33 | se kopi susu | [["BRV-001",1]] | [["BRV-001",1]] | ya |
| 34 | 4 dimsum ayam, 2 chicken wings, 3 air mineral | [["SNK-006",4],["SNK-002",2],["MNM-600",3]] | [["SNK-006",4],["SNK-002",2],["MNM-600",3]] | ya |
| 35 | 1 kopi susu buat Tamu Baru | [["BRV-001",1]] | [["BRV-001",1]] | ya |
| 36 | lima pisang goreng keju dan empat singkong keju | [["SNK-003",5],["SNK-005",4]] | [["SNK-003",5],["SNK-005",4]] | ya |
