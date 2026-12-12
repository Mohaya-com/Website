# Requirements — Mohaya Compound

> Source: `CLAUDE.odt` supplied by the product owner (approved requirements), converted to Markdown
> verbatim below. The visual reference is `Mohaya-Compound.html` (see `docs/DESIGN-SYSTEM.md`).
> Where this document and later written decisions from the product owner differ, the decision log
> at the end wins.

## Decision log
| Date | Decision |
|---|---|
| 2026-12-11 | Build the new app in `mohaya-compound/` inside the existing `Website` repo; the older Next.js/Expo visitor app and `Gold/` stay untouched. |
| 2026-12-11 | Work phase by phase with owner approval before each phase, and a design screenshot approved before each page is built. |
| 2026-12-11 | One primary resident account per villa logs in with the villa number. Additional household members are out of scope for now. |
| 2026-12-11 | Admin access requires MFA (TOTP, AAL2) and is enforced in the database. |
| 2026-12-11 | Identity capture (real IDs, OCR on real documents) stays disabled; synthetic data only until PDPL review. |

---

# Original specification — MOHAYA COMPOUND
### Smart Residential Management System
### مجمع المحيا السكني

## 1. YOUR ROLE
Act as an elite multidisciplinary software development team consisting of:
- Senior Software Architect
- Senior Business Analyst
- Award-winning UI/UX Designer
- Senior Full-Stack Developer
- Database Architect
- Cybersecurity Engineer
- DevOps Engineer
- Quality Assurance Engineer
Your mission is to design, develop, test, and prepare a complete, secure, scalable, and maintainable residential management application for Mohaya Compound.
Build a functional application, not just a static website or UI prototype.

## 2. PROJECT OBJECTIVES
Create a centralized platform for:
- Visitor management
- Delivery worker management
- Entry and exit registration
- Digital visitor invitations
- QR access passes
- Maintenance requests
- Resident management
- Security operations
- Administrative management
- Real-time notifications and reporting
The most important objectives are simplicity, security, speed, and excellent user experience.
Security guards must be able to perform daily operations within seconds and with minimal interaction.

## 3. TECHNOLOGY STACK
Use free-tier services and open-source technologies.
Frontend:
- React
- TypeScript
- Vite
- Tailwind CSS
- shadcn/ui
- Lucide React
- React Hook Form
- Zod
Backend:
- Supabase
- Supabase Authentication
- Supabase Edge Functions
- Supabase Realtime
- Supabase Storage
- Row Level Security (RLS)
Database:
- PostgreSQL
Hosting:
- Cloudflare Pages Free Tier
Version Control:
- GitHub Private Repository
OCR:
- Tesseract.js
- Arabic and English language recognition
- Local, on-device image processing
QR Code:
- qrcode
- ZXing Browser
Notifications:
- Web Push API
- VAPID
- Service Workers
- Supabase Realtime
- Persistent in-app notifications
Charts:
- Recharts
Internationalization:
- i18next
Testing:
- Vitest
- Playwright
PWA:
- vite-plugin-pwa
- Web Application Manifest
- Service Workers
Do not introduce mandatory paid APIs or services.
Do not activate billing or paid subscriptions automatically.
Use synthetic data for development and cloud staging.

## 4. BRAND IDENTITY
Brand Name:
Mohaya Compound
Arabic Name:
مجمع المحيا السكني
Creative Direction:
Contemporary Sanctuary
Brand Personality:
- Minimal
- Luxurious
- Elegant
- Calm
- Exclusive
- Professional
- Secure
Visual inspiration:
- Saudi desert landscapes
- Sand dunes
- Palm trees
- Warm desert sunlight
- Contemporary Saudi residential architecture
- Premium residential communities
Use the attached Mohaya-Compound.html as the approved visual design reference.
Color Palette:
Primary: #183C34
Secondary: #16876B
Sand: #E6D3AC
Background: #F7F3EA
Accent Gold: #BFA36D
Dark Green: #102F29
Warning: #B9842F
Error: #C44740
Typography:
- Noto Sans Arabic or IBM Plex Sans Arabic
Design principles:
- Generous whitespace
- Distinctive typography
- Modern iconography
- Consistent spacing
- Premium visual experience
- Subtle and purposeful animations
- Accessible color contrast
- Clear visual hierarchy
Avoid:
- Generic templates
- Excessive gradients
- Visual clutter
- Unnecessary animations
- Overcomplicated forms
- Excessively decorative dashboards
- Interfaces that look AI-generated

## 5. RESPONSIVE AND ADAPTIVE DESIGN
Build one application that adapts intelligently to:
- iPhone
- Android smartphones
- iPad Mini
- iPad Air
- iPad Pro
- Android tablets
- Laptops
- Desktop computers
- Large desktop monitors
- Foldable devices
- Dual-screen devices
Support:
- Portrait orientation
- Landscape orientation
- Touch interfaces
- Mouse and keyboard
- iPad split-screen and multitasking
Do not simply resize desktop screens for mobile devices.
Create device-appropriate layouts.
Responsive breakpoints:
320–479px: Small Mobile
480–639px: Mobile
640–767px: Small Tablet
768–1023px: Tablet
1024–1279px: Laptop
1280–1535px: Desktop
1536px+: Large Desktop
Mobile:
- Bottom navigation
- Single-column forms
- Large touch targets
- Full-width primary buttons
- One-handed operation
- Mobile-friendly dialogs
- Full-screen camera scanning
Tablet:
- Adaptive sidebar
- Two-column layouts
- Split-view interfaces
- Master-detail layouts
- Support portrait and landscape
Desktop:
- Collapsible side navigation
- Top navigation bar
- Multi-column dashboards
- Advanced data tables
- Search, filters and reporting
Ensure:
- No unintended horizontal scrolling
- No clipped text
- No overlapping elements
- Minimum recommended touch target of 44x44 CSS pixels
- Correct safe-area handling on iPhone

## 6. LANGUAGE SUPPORT
The application must be fully bilingual.
Default language: Arabic.
Additional language: English.
Requirements:
- Native Arabic RTL
- English LTR
- Instant language switching
- Persist language preference
- Correct direction for icons, text, forms and navigation
- Arabic and English date and time formatting
Use Asia/Riyadh timezone for displayed dates and times.

## 7. USER ROLES
Implement three primary user roles:
1. RESIDENT
2. SECURITY_GUARD
3. ADMIN
Each role must have a dedicated dashboard and permission set.
Enforce role-based access control at the backend and database levels.
Do not rely only on frontend UI restrictions.

## 8. HOMEPAGE
Design a premium homepage with:
- Mohaya Compound branding
- Desert landscape and palm trees
- Elegant hero section
- Clear value proposition
- Primary login button
- Resident registration button
- Visitor management introduction
- Delivery management introduction
- Maintenance services introduction
- Access portals for the three user roles
- Arabic and English language switcher
Use the following main message:
Arabic:
مجتمعك. خدماتك. بكل سهولة.
English:
Your Community. Your Services. Simply Connected.

## 9. LOGIN PAGE
Create a unified login experience.
User can select:
- Resident
- Security Guard
- Administrator
Resident login:
- Villa number
- Password
Security login:
- Employee ID or username
- Password
Admin login:
- Username
- Password
- Multi-factor authentication
Include:
- Show/hide password
- Forgot password
- Remember me, subject to secure session policy
- Secure logout
- Session expiration
- Account suspension
Use a secure server-side mechanism to resolve usernames and villa numbers to authentication accounts.
Prevent account enumeration.
Implement login rate limiting.
Never store or log plaintext passwords.

## 10. RESIDENT REGISTRATION
Allow residents to register independently.
Required fields:
- Villa number
- Full name
- Mobile number
- National ID or Iqama number, subject to approved privacy policy
- Password
- Confirm password
Registration workflow:
Registration Submitted
→ Pending Admin Approval
→ Admin Verification
→ Approved or Rejected
→ Account Activated
Account statuses:
- Pending Approval
- Active
- Rejected
- Suspended
Prevent duplicate active primary accounts for the same villa.
Residents cannot access protected services before approval.
Only admins may create security guard or additional admin accounts.

## 11. RESIDENT DASHBOARD
Create a simple and luxurious dashboard.
Include:
- Welcome message
- Resident name
- Villa number
- Notifications
- Active deliveries
- Expected visitors
- Active maintenance requests
Main services:
1. Invite Visitor
2. Request Maintenance
3. My Deliveries
4. My Visitors
5. My Requests
6. My Profile
Display active delivery notifications prominently.
Allow delivery confirmation with one tap.
Mobile:
Use bottom navigation.
Tablet and Desktop:
Use adaptive sidebar navigation and service cards.
Residents must only access information related to their own villa.

## 12. SECURITY GUARD DASHBOARD
This is the most important operational interface.
Design a very simple, fast and intuitive dashboard.
Display only four primary actions:
1. Delivery Entry
2. Visitor Entry
3. Check-out
4. People Inside Compound
Use large buttons and recognizable icons.
Display:
- Number of visitors inside
- Number of expected visitors
- Active security alerts
- Current active visits
Provide immediate check-out actions directly from the active visitors list.
Do not display complex analytics or maintenance management features.
Security guards must be able to operate the application with minimal training.
Performance acceptance targets:
- First-time delivery entry: 10–20 seconds
- Returning delivery worker: 5–10 seconds
- QR visitor entry: 2–5 seconds
- Check-out: approximately 2–3 seconds
Measure these targets on real devices before production approval.

## 13. DELIVERY MANAGEMENT
Create an express delivery registration process.
Required workflow:
Identify Delivery Worker
→ Retrieve or Create Visitor Profile
→ Enter Villa Number
→ Check-in
→ Notify Resident
→ Resident Confirms Receipt
→ Security Records Check-out
Collect only necessary information:
- Full name
- National ID or Iqama number, where authorized
- ID expiration date, where available and authorized
- Destination villa number
Automatically register:
- Entry date and time
- Delivery confirmation time
- Exit date and time
- Total visit duration
- Security guard ID
- Visit status
Do not require:
- Delivery company
- Nationality
- Vehicle details
- Mobile number
These may be optional configurable fields if required by compound policy.

## 14. FAST RETURNING VISITOR MANAGEMENT
Do not create duplicate visitor profiles.
For returning delivery workers:
- Retrieve their existing information quickly.
- Verify identity against the existing record.
- Require only destination villa selection.
- Register the new visit.
- Notify the resident automatically.
Use protected server-side identity matching and indexed lookup fields.
Use a keyed HMAC index for authorized identity-number lookups, not an ordinary unsalted hash.
Avoid re-entering existing information unnecessarily.

## 15. SMART OCR
Implement an optional OCR module using Tesseract.js.
Support Arabic and English documents.
Development and staging:
Use synthetic identity documents only.
Real identity capture must remain disabled until Mohaya Compound confirms that the proposed processing and official-document capture are legally authorized.
When authorized, the OCR module should:
- Open the device camera.
- Detect the document.
- Extract approved identity fields.
- Recognize Arabic and English names and numerals.
- Extract expiration date where available.
- Display extracted information for quick verification.
- Allow correction of low-confidence fields.
- Automatically discard temporary document images.
- Avoid uploading or retaining raw document images.
Use preloaded OCR language models for improved speed.
Provide manual entry when OCR fails.
OCR extracts text; it does not verify document authenticity.

## 16. DELIVERY NOTIFICATIONS
When a delivery worker checks in:
Send the resident an immediate notification:
عامل التوصيل دخل المجمع وهو في الطريق إليك.
Display:
- Delivery worker name
- Entry time
- Current status
Provide two primary actions:
- تم استلام الطلب
- لا يوجد طلب خاص بي
When the resident confirms delivery:
Notify security immediately.
When the resident rejects the delivery:
Create an alert for security to investigate.
Resident delivery confirmation must never automatically check the worker out.
If the worker leaves without confirmation:
Record the actual exit and flag the missing confirmation.
Never prevent someone from leaving merely because delivery confirmation is missing.

## 17. EXPRESS CHECK-OUT
Allow security guards to record departure through:
- Active visitor list
- Search by name
- Search by villa number
- QR scanning where applicable
- Protected identity lookup where authorized
After matching the departing person to the active visit:
One tap:
CHECK-OUT
Automatically:
- Record exit time
- Calculate duration
- Close the visit
- Notify resident
- Update active visitor count
Prevent duplicate check-out records.

## 18. VISITOR INVITATIONS
Allow residents to invite visitors.
Required invitation information:
- Visitor name
- Visitor mobile number
- Visit date
- Visit time
- Invitation validity period
Automatically populate:
- Resident information
- Villa number
- Compound information
Generate:
- Unique QR access pass
- Secure invitation URL
- Digital visitor pass
The digital visitor pass must display:
- Mohaya Compound name
- Visitor name
- Villa number
- Visit date and time
- Host contact number where authorized
- Google Maps location link
- QR code
- Invitation status
Do not expose personal data directly inside the QR code.
Use an opaque, cryptographically secure token.
Allow sharing through:
- Native device share functionality
- Manual WhatsApp sharing
- Copy link
Do not require a paid WhatsApp Business API.
Visitors must not need to download the application.
Notify security immediately when invitations are created.

## 19. VISITOR CHECK-IN
Security guard workflow:
Scan QR
→ Validate invitation
→ Verify visitor identity as required
→ Confirm Check-in
Automatically:
- Validate date and time
- Verify invitation status
- Prevent QR reuse
- Reject expired or cancelled invitations
- Record entry
- Notify resident
Allow residents to cancel future invitations.
For visitors without an invitation:
Allow security to create an approval request for the resident before admission.

## 20. MAINTENANCE MANAGEMENT
Create a maintenance request module.
Maintenance categories:
1. Plumbing / سباك
2. Carpentry / نجار
3. Electrical / كهربائي
4. Tiling / بلاط
5. Air Conditioning / مكيفات
6. Gardening / مزارع
7. Other / أخرى
Resident request form:
- Maintenance category
- Brief problem description
- Optional photos
- Priority: Normal or Urgent
- Preferred appointment, optional
Automatically populate:
- Resident name
- Villa number
- Contact information
- Date and time
- Request reference number
Maintenance workflow:
Submitted
→ Accepted
→ Assigned
→ Scheduled
→ In Progress
→ Completed
→ Resident Confirmation
→ Closed
Additional statuses:
- Cancelled
- Reopened
- On Hold
Allow residents to:
- Track request status
- Receive updates
- Confirm issue resolution
- Reopen unresolved requests
- Rate service quality
Allow admins to:
- Review new requests
- Assign technicians
- Schedule appointments
- Update request status
- Monitor overdue requests
- Add work notes
- Review service ratings
External technicians must receive an authorized visitor pass when required.
Do not require guards to manage maintenance tickets.

## 21. SMART VISIT TIMER
Calculate visit duration automatically.
Example thresholds:
Delivery visit:
- 15 minutes: Warning
- 25 minutes: Escalation
All thresholds must be configurable by admins.
Display:
- Green: Within normal duration
- Amber: Approaching threshold
- Red: Overdue
An overdue visit is an alert for human review, not automatic evidence of wrongdoing.

## 22. ADMIN DASHBOARD
Build a comprehensive administration portal.
Modules:
- Executive Dashboard
- Villas Management
- Residents Management
- Registration Approval Center
- Security Guard Management
- Delivery Management
- Visitor Management
- Maintenance Management
- Technician Management
- Notifications
- Security Alerts
- Reports and Analytics
- Audit Logs
- System Settings
Dashboard KPIs:
- Total villas
- Registered villas
- Active residents
- Pending registrations
- Visitors today
- Deliveries today
- Visitors currently inside
- Overdue visits
- Average delivery visit duration
- Open maintenance requests
- Completed maintenance requests
- Urgent maintenance requests
- Resident satisfaction
Provide:
- Search
- Date filters
- Status filters
- Pagination
- CSV export
- Responsive charts
- Detailed reports
Restrict exports according to role permissions and privacy policies.

## 23. DATABASE ARCHITECTURE
Use a normalized relational PostgreSQL database.
Create SQL migrations for:
- compounds
- villas
- profiles
- compound_memberships
- resident_registration_requests
- visitor_profiles
- visitor_invitations
- access_visits
- delivery_confirmations
- maintenance_categories
- maintenance_requests
- maintenance_technicians
- maintenance_assignments
- maintenance_history
- maintenance_attachments
- notifications
- push_subscriptions
- notification_outbox
- security_alerts
- audit_logs
- system_settings
Use:
- UUID primary keys
- Foreign keys
- Unique constraints
- Check constraints
- Indexed search fields
- Server-generated timestamps
- UTC time storage
- Atomic transactions
- Controlled status transitions
Prevent:
- Duplicate profiles
- Duplicate active visits
- Duplicate invitations
- Duplicate submissions
- Invalid status transitions
Design the system for future multi-compound support without adding unnecessary complexity to the initial implementation.

## 24. SECURITY AND PRIVACY
Implement security by design.
Mandatory requirements:
- Row Level Security on application data tables
- Role-based access control
- Compound-level data isolation
- Villa-level data isolation
- Server-side input validation
- Secure authentication
- Rate limiting
- Secure secret management
- Encrypted approved identity fields
- Masked identity numbers
- Private file storage
- Secure file validation
- Signed or authorized attachment access
- Tamper-resistant audit logs
- Data retention policies
- Secure deletion procedures
- Regular database backups
- Backup restoration testing
Never expose service-role credentials to the frontend.
Never commit passwords, API secrets or actual personal information to GitHub.
Never expose sensitive information in:
- Application logs
- Analytics
- Push notifications
- Public URLs
- Public storage
- Cached browser responses
Use synthetic data only until Saudi PDPL, identity-document processing and cross-border data transfer requirements have been reviewed and approved.
Keep deployment portable to an approved self-hosted environment in Saudi Arabia.

## 25. NOTIFICATION SYSTEM
Implement persistent in-app notifications and supported Web Push notifications.
Notification events:
- Delivery worker entered
- Delivery received
- Delivery worker exited
- Visitor invitation created
- Visitor arrived
- Visitor exited
- Visit overdue
- Maintenance request created
- Maintenance request accepted
- Maintenance appointment scheduled
- Maintenance completed
- Registration approved or rejected
Use a notification outbox to handle failures and retries.
Prevent duplicate notifications.
Provide a fallback when push notifications are unavailable.
Never include identity numbers or other sensitive data in notification payloads.

## 26. PROGRESSIVE WEB APP
Make the application installable on:
- iPhone
- Android
- iPad
- Tablets
- Desktop computers
Include:
- Web App Manifest
- Application icons
- Standalone display mode
- Splash screen
- Service worker
- Web Push where supported
- Secure session management
- Update notifications
- Connection status
Support installation without app-store publication.
Cache only the application shell and non-sensitive assets.
Do not cache personal records or grant access using stale offline permissions.
When the network is unavailable, display a clear connection warning and the approved manual security procedure.

## 27. PERFORMANCE
Optimize for affordable mobile devices and average internet connections.
Requirements:
- Lazy loading
- Code splitting
- Optimized images
- Efficient database queries
- Indexed search
- Server-side pagination
- Scoped realtime subscriptions
- Minimal network requests
- Fast form submissions
- Loading indicators
- Clear failure and retry actions
Do not show successful entry or exit registration until confirmed by the server.
Guard workflows must remain extremely simple.

## 28. ACCESSIBILITY
Follow WCAG 2.2 AA.
Ensure:
- Accessible contrast
- Semantic HTML
- Keyboard navigation
- Visible focus indicators
- Screen-reader labels
- Accessible error messages
- Touch-friendly controls
- Reduced-motion support
Verify compliance through automated and manual testing.

## 29. REQUIRED PROJECT STRUCTURE
mohaya-compound/
  CLAUDE.md
  README.md
  .env.example
  docs/
    REQUIREMENTS.md
    DESIGN-SYSTEM.md
    ARCHITECTURE.md
    DATABASE-ERD.md
    SECURITY.md
    DEPLOYMENT.md
    TEST-PLAN.md
    PROGRESS.md
  src/
    components/
    layouts/
    pages/
    features/
      auth/
      residents/
      security/
      visitors/
      deliveries/
      maintenance/
      admin/
      notifications/
    hooks/
    services/
    lib/
    types/
    i18n/
  supabase/
    migrations/
    functions/
    seed.sql
  public/
  tests/
Use modular, reusable, maintainable code.

## 30. TESTING REQUIREMENTS
Use Vitest and Playwright.
Test screen resolutions:
- 320x568
- 375x812
- 390x844
- 430x932
- 768x1024
- 820x1180
- 1024x1366
- 1280x800
- 1440x900
- 1920x1080
Test both Arabic and English.
Test portrait and landscape.
Functional tests must cover:
- Resident registration
- Admin approval
- Login and logout
- Role-based permissions
- Cross-villa access prevention
- Delivery check-in
- Returning worker registration
- Delivery confirmation
- Delivery check-out
- Duplicate submission prevention
- Visitor invitation
- QR validation
- Expired QR detection
- QR reuse prevention
- Maintenance request submission
- Maintenance status updates
- Resident confirmation
- Notifications
- Data privacy and access restrictions
Generate and use synthetic test accounts.
Never use real identity information in test environments.

## 31. IMPLEMENTATION PHASES
Phase 1:
Architecture, requirements, design system and project setup.
Phase 2:
Database, authentication and authorization.
Phase 3:
Homepage, login, registration and role dashboards.
Phase 4:
Delivery management and express entry/exit.
Phase 5:
Visitor invitations and QR management.
Phase 6:
Maintenance management.
Phase 7:
Notifications, PWA and synthetic-data OCR.
Phase 8:
Admin reporting and analytics.
Phase 9:
Security, responsive, accessibility and performance testing.
Phase 10:
Free-tier staging deployment and documentation.
Complete each phase before proceeding.
Run automated tests, fix discovered issues, and update PROGRESS.md after every phase.

## 32. DEVELOPMENT RULES
Do not:
- Build only static pages.
- Use placeholder functionality in completed features.
- Invent test results.
- Ignore security warnings.
- Introduce unnecessary dependencies.
- Hardcode secrets.
- Automatically purchase services.
- Deploy real personal data to unapproved cloud environments.
- Create overly complex interfaces.
- Stop after producing a development plan.
Do:
- Use working database-backed functionality.
- Apply clean software architecture.
- Create reusable components.
- Implement proper error handling.
- Verify every critical workflow.
- Maintain visual consistency.
- Keep development documentation current.
- Optimize for speed and simplicity.
If credentials or external account setup are required, complete all independent local work first and identify the exact remaining configuration.

## 33. FINAL DELIVERABLES
Deliver:
1. Complete functional source code.
2. Database schema and ER diagram.
3. SQL migrations.
4. Security and RLS policies.
5. Responsive UI for all three roles.
6. Arabic and English translations.
7. Synthetic test data.
8. Automated tests.
9. PWA configuration.
10. Local installation guide.
11. Free-tier staging deployment guide.
12. Backup and restoration guide.
13. Security documentation.
14. Administrator user guide.
15. Resident user guide.
16. Security guard quick reference guide.

## 34. FINAL QUALITY REVIEW
Evaluate the application as an award-winning software product.
Score the delivered application against:
- Visual Design
- User Experience
- Accessibility
- Performance
- Security
- Reliability
- Code Quality
- Mobile Responsiveness
- Operational Simplicity
Identify the weakest areas.
Fix all critical and high-priority issues.
Do not claim production readiness until real-device testing, security review, privacy approval and deployment validation are completed.
# START NOW
Inspect the provided design reference.
Create CLAUDE.md and the required architecture and project documentation.
Initialize the project and begin implementation.
Work autonomously through the development phases, using free-tier and open-source technologies.
Build Mohaya Compound as a premium, fast, secure and exceptionally simple residential management platform.

