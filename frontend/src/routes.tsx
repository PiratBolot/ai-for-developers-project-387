import { Route, Routes } from "react-router";

import { SiteLayout } from "@/layouts/SiteLayout";
import { AvailabilityPage } from "@/pages/AvailabilityPage";
import { BookPage } from "@/pages/BookPage";
import { HomePage } from "@/pages/HomePage";
import { MeetingsPage } from "@/pages/MeetingsPage";
import { MeetingTypesPage } from "@/pages/MeetingTypesPage";
import { NotFoundPage } from "@/pages/NotFoundPage";

export function RootRoutes() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route index element={<HomePage />} />
        <Route path="book" element={<BookPage />} />
        <Route path="owner/meeting-types" element={<MeetingTypesPage />} />
        <Route path="owner/availability" element={<AvailabilityPage />} />
        <Route path="owner/meetings" element={<MeetingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
