# podm-girl-viewer

หน้าเว็บ three.js แสดงตัวละคร **PODM Girl v1** ยืนท่า idle บนเวที มีแผงเลือกด้านล่าง (Body type / Hair / Tops / Bottoms / Shoes)

- ลิงก์ที่เปิดดูได้: https://tangoodgames0-png.github.io/podm-girl-viewer/
- เป็นไฟล์ static ล้วน ไม่มีขั้นตอน build ฝั่ง DEV เปิดผ่านเว็บเซิร์ฟเวอร์อะไรก็ได้ เช่น `npx serve .` แล้วเปิด `index.html`
  - เปิดตรงจากไฟล์ (`file://`) ไม่ได้ เพราะ ES module และ fetch ไม่ทำงาน

## ไฟล์

| ไฟล์ | คืออะไร |
|---|---|
| `index.html` + `app.js` | หน้าแอป (UI, กล้อง, ไฟ, เล่นท่า, เปลี่ยนทรงผม, spring ของเปีย) |
| `assets/podm_v1.glb` | ตัวละคร + ชุดปัจจุบัน + ผมมวย + ท่า idle ในไฟล์เดียว (Draco) |
| `assets/hair_bob.glb`, `hair_braids.glb`, `hair_ponytail.glb` | ทรงผมแยก ผูกกับกระดูกตัวละครตามชื่อกระดูก |
| `assets/scene_podm_v1.json` | ค่าแสง กล้อง สี และชื่อท่า |
| `vendor/` | three.js, GLTFLoader, DRACOLoader และตัวถอด Draco |

ทุก URL ของไฟล์มี `?v=<hash>` ต่อท้าย ไฟล์ที่เปลี่ยนจะไม่ค้าง cache

## ตัวละคร

- **โครงกระดูก:** CC_Base_ ของ Character Creator 101 ชิ้น แบบ skinned
- **ท่า idle:** `cc5_idle_f_toon` ยาว 272 เฟรม @24fps = 11.29 วิ วนลูปได้
  - ในคลิปมี shape key กะพริบตา (`eyeBlinkLeft/Right`) 4 ครั้งต่อรอบ
  - แอปแยกเล่น: ตัวช้าลงเหลือ 0.75 เท่า (ค่า `speed` ใน `VERS`) ส่วนกะพริบตาเล่นเวลาจริง
- **ทรงผม:**
  - มวยอยู่ในตัวหลัก
  - bob / braids / ponytail เป็นไฟล์แยก แอปผูกเข้าโครงกระดูกตัวหลักด้วยชื่อกระดูก
  - กระดูกที่มีเฉพาะในไฟล์ผม (เช่นเปีย `Braid_L_*`, `Braid_R_*`) จะถูกเพิ่มใต้กระดูกแม่ชื่อเดียวกัน
- **Spring ของเปีย:**
  - แบบ verlet คล้าย VRM spring bone ที่ 60 Hz
  - มี sphere collider ที่คอและไหล่
  - ค่าอยู่ใน `BRAID_SPRING` ใน `app.js`

## พารามิเตอร์ URL

- `?hair=bun|ponytail|bob|braids` = ทรงผมเริ่มต้น
- `?speed=0.6` = ความเร็วท่า (ค่าเริ่มต้น 0.75)
- `?shot` = ซ่อน UI สำหรับถ่ายภาพ ใช้ร่วมกับ:
  - `&t=4.2` = เวลาในท่า (วินาที)
  - `&az=30` = หมุนกล้อง (องศา)
  - `&focus=body|face|hair|tops|bottoms|shoes`
- `?debug` = เปิดให้เรียก `window.__podm` ได้ (`THREE, scene, loaded, renderer, camera`) ไว้ตรวจ scene และวัด draw call / จำนวนสามเหลี่ยมผ่าน `renderer.info`
- `window.__info` = สถานะโหลด (`ready`, `errors`, `hairs`, `hairMissing`)

## Performance (วัด 4 ธ.ค. 2026)

- ตัว + ชุด + ผมมวยที่เห็นในฉาก ~173k สามเหลี่ยม รวมรอบวาดเงาเป็น ~347k ต่อเฟรม
- draw call 24
- texture บน GPU ~213 MB (ตัวกับชุดใช้ texture 4096 อย่างละรูป)
- ยังไม่ได้ทดสอบบนมือถือจริง

## กำลังทำ (ยังไม่อยู่ใน repo นี้)

- ชุดเปลี่ยนได้ 16 ชุด แยกเป็นเสื้อ / ล่าง / รองเท้า / ของประดับหัว / เครื่องประดับ
- สีผม 3 สี และสีตา 3 สี
- ท่า idle รุ่นใหม่ที่มือแตะหูและประสานมือจริง
- ข้อตกลงไฟล์ชิ้นชุด (glb + json, slot, ซ่อนผิว, spring) และงบ performance ต่อชิ้นอยู่ในแผนงานของทีมผลิต จะเพิ่มเข้า repo เมื่อระบบเปลี่ยนชุดพร้อม
