# دليل المدير — Administrator guide

> بيانات تجريبية فقط في بيئة الاختبار. / Test environment: synthetic data only.

## بالعربية

### الدخول والتحقق الثنائي
ادخل باسم المستخدم وكلمة المرور، ثم **التحقق الثنائي (TOTP)** بتطبيق مصادقة. أول دخول يطلب تفعيله.
بدون التحقق الثنائي لا تظهر أي بيانات إدارية (مفروض في قاعدة البيانات).

### لوحة التحكم
مؤشرات المجتمع والدخول والخروج والصيانة، وطلبات التسجيل المعلقة.

### الأشخاص
- **طلبات التسجيل:** «موافقة» (مع تأكيد) أو «رفض» مع سبب يصل للمتقدم. الطلب لفيلا لها ساكن نشط لا يمكن قبوله.
- **الفلل:** بحث وتصفية، «إضافة فلل» بعدة أرقام أو نطاقات (مثل 121-125، 130)، والتعطيل فقط لفيلا بلا ساكن ولا طلب معلّق.
- **السكان:** بحث بالاسم أو الفيلا أو الجوال، «إيقاف» مع سبب إلزامي يُحفظ في السجل، و«إعادة تفعيل».
- **فريق الأمن:** إنشاء حساب حارس أو مدير (المدير الجديد يفعّل التحقق الثنائي)، وإيقاف/تفعيل (لا يمكنك إيقاف نفسك).

### العمليات
- **الصيانة:** قبول، تعيين فني وموعد، بدء، إكمال؛ تصريح دخول للفني الخارجي؛ إدارة الفنيين.
- **سجلات الزوار والتوصيل:** بحث وتصفية وتصدير CSV (بلا أرقام جوال أو هوية).
- **التنبيهات الأمنية:** مراجعة وحل.
- **التقارير:** فترات جاهزة أو مخصصة (حتى 366 يومًا)، رسوم يومية وساعية، وأعلى الفلل.
- **سجل التدقيق:** كل إجراء مهم مع التحقق من سلامة السلسلة؛ إن ظهر «السلسلة مكسورة» فبلّغ فورًا.

### الإعدادات
مؤقتات الزيارة (تنبيه وتصعيد لكل نوع)، أقصى صلاحية للدعوة، حقول التوصيل الاختيارية، **مدة الاحتفاظ بالبيانات**
(تُطبَّق يوميًا تلقائيًا). كل تغيير يُسجَّل بالقيمة القديمة والجديدة. **تسجيل الهويات والتحقق الثنائي مقفلان**:
لا يغيّرهما إلا المشغّل بعد الموافقة القانونية.

### مسؤوليات
لا تُدخل بيانات حقيقية في بيئة الاختبار. صدّر البيانات فقط للحاجة. راجع التنبيهات يوميًا، وخذ نسخة احتياطية
قبل أي تحديث (انظر docs/BACKUP.md).

## English
- **Sign in + MFA:** username, password, then a TOTP code (set up on first sign-in). Without MFA the database
  returns no admin data.
- **Dashboard:** community, entry/exit and maintenance KPIs; pending registrations.
- **Registrations:** approve (with confirmation) or reject with a reason sent to the applicant; a villa that
  already has an active resident can't be approved.
- **Villas:** search, filters, bulk add ("121-125, 130"), deactivate only when empty with no pending request.
- **Residents:** search; suspend with a required reason (audited); reactivate.
- **Security team:** create guard or admin accounts (new admins enrol MFA); suspend/reactivate (never yourself).
- **Maintenance:** accept, assign technician and appointment, start, complete; gate passes for external
  technicians; technician list.
- **Visitor and delivery logs:** search, filters, CSV export (no mobile or ID numbers).
- **Security alerts:** review and resolve. **Reports:** presets or custom range (max 366 days), daily and hourly
  charts, top villas. **Audit log:** every important action with a chain-integrity check; report a broken chain
  immediately.
- **Settings:** visit timers, maximum pass validity, optional delivery fields, **data retention** (applied daily).
  Every change is audited. Identity capture and admin MFA are locked: only the operator changes them, after
  legal approval.
- Never enter real data in staging. Export only what you need. Back up before updates (`docs/BACKUP.md`).
