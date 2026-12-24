import Foundation
import Testing
@testable import SplitEco

@Suite(.serialized) struct SharedPhotoTests {
    private func file(_ s: String) throws -> URL {
        let u = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try Data(s.utf8).write(to: u)
        return u
    }

    @Test func aPictureIsTakenOnceAndTheLatestWins() throws {
        try SharedPhoto.leave(file("first"))
        try SharedPhoto.leave(file("second"))
        #expect(SharedPhoto.take() == Data("second".utf8))
        #expect(SharedPhoto.take() == nil)
    }
    @Test func anOldPhotoSharedJustNowIsKept() throws {
        let u = try file("old")
        try FileManager.default.setAttributes([.modificationDate: Date.distantPast], ofItemAtPath: u.path)
        try SharedPhoto.leave(u)
        #expect(SharedPhoto.take() == Data("old".utf8))
    }
}
