# EventFlow — Codex Instructions

## Project Overview

EventFlow is an event ingestion and webhook delivery platform.

The backend uses ASP.NET Core with Onion Architecture.
The frontend uses React, TypeScript, Vite and Tailwind CSS.

## Mockup review

Before implementing a new or redesigned page or flow, generate an image preview,
save it under `mockup/`, and show it to the user. Revise it based on their feedback.
Implement the design once the user approves it. Keep the existing Geist typography.

## Mandatory Frontend Documentation

Before implementing or modifying any frontend feature, read:

- docs/DESIGN.md
- docs/EventFlow_Frontend_Plan.md

For visual implementation tasks, also inspect the relevant
reference images when available:

- docs/references/dashboard-light.png
- docs/references/dashboard-dark.png

These documents are the source of truth for the frontend's
visual identity, layout, components and expected functionality.

## Design System

Follow the Sapphire Veil design system defined in DESIGN.md.

Brand colours:

- Ice Blue: #E7F0FA
- Steel Blue: #7BA4D0
- Sapphire Blue: #2E5E99
- Midnight Navy: #0D2440

Requirements:

- Support light and dark mode.
- Use semantic CSS variables for colours.
- Use Geist and Geist Mono typography.
- Use Lucide React icons.
- Maintain consistent spacing and component sizing.
- Follow the responsive layout specifications.
- Preserve accessibility and keyboard navigation.
- Use the dashboard references as visual guidance.

## Frontend Engineering Rules

- Use TypeScript with strict typing.
- Avoid unnecessary use of any.
- Build reusable components.
- Check existing components before creating new ones.
- Keep API calls separate from presentation components.
- Avoid unnecessary dependencies.
- Follow existing project conventions.
- Keep components focused and maintainable.
- Avoid hardcoded colours inside components.
- Avoid duplicating business logic.

## UI/UX Rules

- Avoid excessive gradients and decorative elements.
- Avoid oversized headings and unnecessary whitespace.
- Avoid excessive border radius.
- Maintain consistent visual hierarchy.
- Keep tables readable and information-dense.
- Implement loading, empty, error and success states.
- Provide feedback for user actions.
- Ensure all interactive elements are functional.

## Backend Integration

Before integrating any API:

- Inspect the corresponding backend controller.
- Inspect request and response DTOs.
- Verify authentication requirements.
- Verify role-based permissions.
- Respect existing business rules.
- Handle API errors appropriately.

Do not invent API endpoints or response properties.

Do not introduce mock data into production code.

Report missing backend functionality when it prevents
implementation.

## Security

- Never persist plaintext API keys or signing secrets.
- Never expose credentials through logs.
- Respect the existing authentication architecture.
- Treat webhook payloads and responses as untrusted content.

## Scope

- Frontend implementation belongs in eventFlow.client.
- Avoid unrelated backend changes.
- Preserve existing functionality.
- Do not modify the design system without explicit approval.

## Definition of Done

Before completing a frontend task:

1. Verify compliance with DESIGN.md.
2. Verify light and dark mode compatibility.
3. Check responsive layouts.
4. Run available linting and type checks.
5. Run the frontend production build.
6. Run relevant tests.
7. Check for regressions.
8. Report modified files and outstanding issues.

Do not claim checks passed if they were not executed.