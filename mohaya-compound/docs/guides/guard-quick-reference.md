# دليل الحارس السريع — Security guard quick reference

> بيانات تجريبية فقط في بيئة الاختبار. / Test environment: synthetic data only.

## بالعربية

**الدخول:** اختر «حارس الأمن» وأدخل الرقم الوظيفي (مثل G-1001) أو اسم المستخدم وكلمة المرور.

**الشاشة الرئيسية (البوابة الرئيسية):** عدد من بالداخل، المتوقعون اليوم، التنبيهات، والزيارات النشطة مع مؤقت لكل زيارة.
يتحول المؤقت للأصفر ثم الأحمر عند تجاوز المدة. **تجاوز المدة تنبيه للمراجعة وليس دليلًا على مخالفة.**

### دخول مندوب توصيل (أقل من 10 ثوانٍ)
1. «دخول مندوب».
2. ابحث بالاسم أو اختر من «شوهد مؤخرًا». إن لم يكن مسجلًا: «مندوب جديد» (الاسم، والشركة إن وجدت).
3. أدخل رقم الفيلا ← «تأكيد الدخول». يصل إشعار للساكن فورًا.
4. لا تظهر رسالة النجاح إلا بعد تأكيد الخادم. إن ظهر خطأ، أعد المحاولة؛ لن يُسجَّل الدخول مرتين.

### دخول زائر بدعوة
1. «دخول زائر» ← «تشغيل الكاميرا» ووجّهها إلى رمز QR في جوال الزائر (أو أدخل الرمز يدويًا).
2. تظهر النتيجة: صالحة / منتهية / مستخدمة / ملغاة / لم يبدأ وقتها.
3. تحقق من هوية الزائر حسب سياسة المجمع ← «تأكيد الدخول». الرمز يُستخدم مرة واحدة.

### زائر بدون دعوة
«زائر بدون دعوة» ← رقم الفيلا واسم الزائر ← «إرسال الطلب». انتظر موافقة الساكن ثم «إدخال».
إن رفض الساكن فلا يمكن الإدخال.

### الخروج
«تسجيل الخروج» ← ابحث بالاسم أو الفيلا ← «تسجيل خروج». تُحسب مدة الزيارة تلقائيًا. إن غادر المندوب دون تأكيد الساكن للاستلام
يُنشأ تنبيه للمراجعة.

### التنبيهات
«لم يطلب شيئًا» من الساكن، أو تجاوز المدة، أو خروج دون تأكيد: راجع الموقف ثم «تمت المراجعة».

**لا يرى الحارس طلبات الصيانة ولا بيانات السكان الشخصية.** عند انقطاع الإنترنت يظهر شريط تنبيه؛ لا تعتمد على الشاشة حتى يعود الاتصال.

## English

**Sign in:** choose *Security guard*, enter your employee ID (e.g. G-1001) or username and password.

**Home (Main gate):** people inside, expected today, alerts, and active visits with a timer each. Timers turn
amber then red past the limit. **An overdue visit is a prompt to review, not evidence of wrongdoing.**

- **Delivery entry (under 10 s):** *Delivery entry* → search by name or pick from *Seen recently* (or *New worker*:
  name, company) → villa number → *Confirm entry*. The resident is notified at once. Success shows only after the
  server confirms; retrying never creates a double entry.
- **Visitor with a pass:** *Visitor entry* → *Start camera* → point at the QR on the visitor's phone (or type the
  code). Result: valid / expired / used / cancelled / not yet valid. Verify identity per compound policy →
  *Confirm entry*. Each pass works once.
- **Visitor without a pass:** *Visitor without invitation* → villa + name → *Send request* → wait for *Resident
  approved* → *Admit*. A declined request cannot be admitted.
- **Check-out:** *Check-out* → find by name or villa → *Check out*. Duration is recorded. Leaving without the
  resident's delivery confirmation raises an alert.
- **Alerts:** resident reported *not my order*, over time limit, left without confirmation → review → *Reviewed*.

Guards cannot see maintenance requests or residents' personal details. If the offline banner shows, don't rely
on the screen until the connection is back.
